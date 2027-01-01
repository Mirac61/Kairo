package service

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"io/fs"

	"kairo/internal/domain"
	"kairo/internal/notes"
)

// studyMaxFile begrenzt eine Datei fürs Quiz; die Claude-API nimmt 32 MB je Anfrage, Base64 braucht ein Drittel mehr.
const studyMaxFile = 20 << 20

// StudyStore speichert Themen und Lernstand (repository.StudyRepository).
type StudyStore interface {
	Topics(ctx context.Context, projectID string) ([]domain.StudyTopic, error)
	Topic(ctx context.Context, id string) (domain.StudyTopic, error)
	SetWeight(ctx context.Context, projectID, path string, weight int) error
	SetContent(ctx context.Context, id string, c domain.StudyContent) error
	SaveState(ctx context.Context, t domain.StudyTopic) error
	SetRequires(ctx context.Context, requires map[string][]string) error
	ExamStyle(ctx context.Context, projectID string) (files, style string, err error)
	SetExamStyle(ctx context.Context, projectID, files, style string) error
}

// StudyNotes ist der Notizordner mit dem Stoff (notes.Store).
type StudyNotes interface {
	Tree() ([]notes.Node, error)
	Read(p string) (content, version string, err error)
	Open(p string) (*os.File, fs.FileInfo, error)
}

// StudyService: Lernthemen je Modul und Quiz-Ergebnisse.
type StudyService struct {
	store    StudyStore
	notes    StudyNotes
	projects *ProjectService
	loc      *time.Location
	now      func() time.Time
	calendar *CalendarService // nil = ohne Lernplan
}

// NewStudyService erzeugt den StudyService. now ist die Uhr (nil = time.Now).
func NewStudyService(store StudyStore, n StudyNotes, projects *ProjectService, loc *time.Location, now func() time.Time) *StudyService {
	if now == nil {
		now = time.Now
	}
	return &StudyService{store: store, notes: n, projects: projects, loc: loc, now: now}
}

// Study ist die Lernseite eines Moduls. Files sind Dateien im Ordner, die (noch) kein Thema sind.
type Study struct {
	Project domain.Project
	Topics  []domain.StudyTopic
	Files   []string
	Exams   []string // Altklausuren, nach denen Jarvis die Aufgaben stellt
}

func (s *StudyService) today() time.Time {
	d := s.now().In(s.loc)
	return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, time.UTC)
}

// Get liefert Themen und übrige Dateien eines Moduls.
func (s *StudyService) Get(ctx context.Context, projectID string) (Study, error) {
	p, err := s.module(ctx, projectID)
	if err != nil {
		return Study{}, err
	}
	topics, err := s.store.Topics(ctx, projectID)
	if err != nil {
		return Study{}, err
	}
	sortTopics(topics)
	files, err := s.files(p.NotesFolder)
	if err != nil {
		return Study{}, err
	}
	out := Study{Project: p, Topics: []domain.StudyTopic{}, Files: []string{}, Exams: oldExams(p.NotesFolder, files)}
	taken := map[string]bool{}
	for _, t := range topics {
		if t.Weight > 0 {
			t.Missing = !slices.Contains(files, t.Path)
			out.Topics = append(out.Topics, s.beforeExam(p, t))
			taken[t.Path] = true
		}
	}
	for _, f := range files {
		if !taken[f] {
			out.Files = append(out.Files, f)
		}
	}
	return out, nil
}

// StudyDeck ist das Lernkarten-Fach eines Moduls. Liegt sein Ordner ganz oben, ist es das Fach der Notizkarten darin;
// bei Uni/AlgoDat wäre das „Uni“ für alle Module, darum gilt dort der Modulname.
func StudyDeck(p domain.Project) string {
	if p.NotesFolder == "" || strings.Contains(p.NotesFolder, "/") {
		return p.Name
	}
	return p.NotesFolder
}

// Exams liefert die nächste künftige Prüfung der aktiven Module je Lernkarten-Fach und je Notizordner (mit / am Ende).
func (s *StudyService) Exams(ctx context.Context) (map[string]time.Time, error) {
	ps, err := s.projects.List(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]time.Time{}
	for _, p := range ps {
		exam, ok := s.exam(p)
		if !ok || p.Kind != domain.KindModule || p.Status != domain.ProjectActive {
			continue
		}
		keys := []string{StudyDeck(p)}
		if p.NotesFolder != "" {
			keys = append(keys, p.NotesFolder+"/")
		}
		for _, k := range keys {
			if old, ok := out[k]; !ok || exam.Before(old) {
				out[k] = exam
			}
		}
	}
	return out, nil
}

// exam ist der Prüfungstag, wenn er noch kommt.
func (s *StudyService) exam(p domain.Project) (time.Time, bool) {
	if p.ExamDate == nil {
		return time.Time{}, false
	}
	exam, err := time.Parse(time.DateOnly, *p.ExamDate)
	return exam, err == nil && exam.After(s.today())
}

// beforeExam legt die letzte Wiederholung eines Themas vor die Prüfung. Nur für die Anzeige, gespeichert wird der Termin nach SM-2:
// So stimmt er auch, wenn sich das Prüfungsdatum ändert.
func (s *StudyService) beforeExam(p domain.Project, t domain.StudyTopic) domain.StudyTopic {
	if exam, ok := s.exam(p); ok {
		t.State = t.State.BeforeExam(exam, t.ID)
	}
	return t
}

func (s *StudyService) module(ctx context.Context, id string) (domain.Project, error) {
	p, err := s.projects.Get(ctx, id)
	if err == nil && p.Kind != domain.KindModule {
		err = fmt.Errorf("%w: nur Uni-Module haben eine Lernseite", domain.ErrInvalid)
	}
	return p, err
}

// files listet .md und .pdf im Ordner samt Unterordnern. Fehlt der Ordner, ist die Liste leer.
func (s *StudyService) files(folder string) ([]string, error) {
	if folder == "" {
		return nil, nil
	}
	tree, err := s.notes.Tree()
	if err != nil {
		return nil, err
	}
	var out []string
	var walk func([]notes.Node)
	walk = func(ns []notes.Node) {
		for _, n := range ns {
			if n.Dir {
				walk(n.Children)
			} else if k := notes.Kind(n.Path); (k == "md" || k == "pdf") && strings.HasPrefix(n.Path, folder+"/") {
				out = append(out, n.Path)
			}
		}
	}
	walk(tree)
	slices.SortStableFunc(out, naturalCompare)
	return out, nil
}

func sortTopics(ts []domain.StudyTopic) {
	slices.SortStableFunc(ts, func(a, b domain.StudyTopic) int { return naturalCompare(a.Path, b.Path) })
}

// naturalCompare sortiert Zahlen nach Wert: Kapitel K2 vor K10.
func naturalCompare(a, b string) int {
	a, b = strings.ToLower(a), strings.ToLower(b)
	for a != "" && b != "" {
		da, db := digits(a), digits(b)
		if da != "" && db != "" {
			na, _ := strconv.ParseUint(da, 10, 64)
			nb, _ := strconv.ParseUint(db, 10, 64)
			if na != nb {
				if na < nb {
					return -1
				}
				return 1
			}
			a, b = a[len(da):], b[len(db):]
			continue
		}
		if a[0] != b[0] {
			return int(a[0]) - int(b[0])
		}
		a, b = a[1:], b[1:]
	}
	return len(a) - len(b)
}

func digits(s string) string {
	i := 0
	for i < len(s) && s[i] >= '0' && s[i] <= '9' {
		i++
	}
	return s[:i]
}

// SetWeight nimmt Dateien als Themen auf (1) oder lässt sie weg (0).
func (s *StudyService) SetWeight(ctx context.Context, projectID string, paths []string, weight int) error {
	if weight < 0 || weight > 1 || len(paths) == 0 {
		return fmt.Errorf("%w: paths und weight 0 oder 1 nötig", domain.ErrInvalid)
	}
	p, err := s.module(ctx, projectID)
	if err != nil {
		return err
	}
	known, err := s.files(p.NotesFolder)
	if err != nil {
		return err
	}
	topics, err := s.store.Topics(ctx, projectID)
	if err != nil {
		return err
	}
	for _, t := range topics { // auch Themen, deren Datei verschoben wurde, lassen sich weglassen
		known = append(known, t.Path)
	}
	for _, f := range paths {
		if !slices.Contains(known, f) {
			return fmt.Errorf("%w: %s liegt nicht im Ordner des Moduls", domain.ErrInvalid, f)
		}
	}
	for _, f := range paths {
		if err := s.store.SetWeight(ctx, projectID, f, weight); err != nil {
			return err
		}
	}
	s.refill(ctx, p)
	return nil
}

// SetRequires ersetzt, was vor einem Thema sitzen sollte.
func (s *StudyService) SetRequires(ctx context.Context, topicID string, requires []string) error {
	t, err := s.store.Topic(ctx, topicID)
	if err != nil {
		return err
	}
	topics, err := s.store.Topics(ctx, t.ProjectID)
	if err != nil {
		return err
	}
	graph := map[string][]string{}
	for _, o := range topics {
		graph[o.ID] = o.Requires
	}
	for _, r := range requires {
		if _, ok := graph[r]; !ok || r == topicID {
			return fmt.Errorf("%w: Voraussetzung ist kein anderes Thema dieses Moduls", domain.ErrInvalid)
		}
	}
	graph[topicID] = requires
	if domain.HasCycle(graph) {
		return fmt.Errorf("%w: die Voraussetzungen würden im Kreis laufen", domain.ErrInvalid)
	}
	return s.store.SetRequires(ctx, map[string][]string{topicID: requires})
}

// Chosen liefert das Modul und seine gewählten Themen in Reihenfolge.
func (s *StudyService) Chosen(ctx context.Context, projectID string) (domain.Project, []domain.StudyTopic, error) {
	p, err := s.module(ctx, projectID)
	if err != nil {
		return p, nil, err
	}
	all, err := s.store.Topics(ctx, projectID)
	if err != nil {
		return p, nil, err
	}
	sortTopics(all)
	return p, slices.DeleteFunc(all, func(t domain.StudyTopic) bool { return t.Weight == 0 }), nil
}

// ApplySuggestion übernimmt vorgeschlagene Kanten {Thema, Voraussetzung} als Nummern in topics (ab 1). Die Liste kommt
// vom Modell: Unbekannte Nummern, Selbstbezüge, Kreise und mehr als zwei je Thema fallen weg.
func (s *StudyService) ApplySuggestion(ctx context.Context, projectID string, topics []domain.StudyTopic, edges [][2]int) error {
	all, err := s.store.Topics(ctx, projectID)
	if err != nil {
		return err
	}
	graph := map[string][]string{}
	for _, t := range all {
		graph[t.ID] = t.Requires
	}
	next := map[string][]string{}
	for _, t := range topics {
		next[t.ID], graph[t.ID] = nil, nil
	}
	found := false
	for _, e := range edges {
		a, b := e[0]-1, e[1]-1
		if a < 0 || b < 0 || a >= len(topics) || b >= len(topics) || a == b {
			continue
		}
		id, req := topics[a].ID, topics[b].ID
		if len(next[id]) >= 2 || slices.Contains(next[id], req) {
			continue
		}
		graph[id] = append(next[id], req)
		if domain.HasCycle(graph) {
			graph[id] = next[id]
			continue
		}
		next[id], found = graph[id], true
	}
	if !found {
		return fmt.Errorf("%w: kein brauchbarer Vorschlag, die bisherigen Voraussetzungen bleiben", domain.ErrInvalid)
	}
	return s.store.SetRequires(ctx, next)
}

// studyMaxExams begrenzt, wie viele Altklausuren Jarvis liest: Danach wiederholen sich die Aufgabentypen.
const studyMaxExams = 4

var (
	examName = regexp.MustCompile(`(?i)pr(ü|u\x{308}|ue)fung|klausur|(^|[^a-z])(exam|prf)s?([^a-z]|$)`)
	examPrep = regexp.MustCompile(`(?i)vorbereitung`)
	// Lösungen liegen oft als „Klausur_A_l.pdf“ neben „Klausur_A.pdf“.
	examSolution = regexp.MustCompile(`(?i)[ _-]+(l|lsg|lös|loes|lo\x{308}s|solution)[^ _-]*$`)
)

// oldExams sucht Altklausuren am Datei- oder Ordnernamen. Gibt es eine Fassung mit Lösung, zählt nur die.
func oldExams(folder string, files []string) []string {
	at := map[string]int{}
	out := []string{}
	for _, f := range files {
		name := strings.TrimSuffix(strings.TrimPrefix(f, folder+"/"), path.Ext(f))
		if !examName.MatchString(name) || examPrep.MatchString(path.Base(name)) {
			continue
		}
		exam := examSolution.ReplaceAllString(name, "")
		if i, ok := at[exam]; ok {
			if exam != name {
				out[i] = f
			}
			continue
		}
		at[exam] = len(out)
		out = append(out, f)
	}
	return out[:min(len(out), studyMaxExams)]
}

// OldExams ist der gemerkte Klausurstil eines Moduls. Files ist nur gefüllt, wenn Jarvis (neu) lesen muss.
type OldExams struct {
	Style string
	Key   string
	Files []StudyFile
}

// OldExams liefert den Klausurstil oder die Dateien, aus denen er entsteht.
func (s *StudyService) OldExams(ctx context.Context, p domain.Project) (OldExams, error) {
	var out OldExams
	files, err := s.files(p.NotesFolder)
	if err != nil {
		return out, err
	}
	size := 0
	for _, f := range oldExams(p.NotesFolder, files) {
		file, err := s.read(f)
		if err != nil {
			slog.Warn("Altklausur nicht lesbar", "datei", f, "err", err)
			continue
		}
		n := len(file.Text) + len(file.PDF)
		if size += n; size > studyMaxFile {
			break
		}
		out.Files = append(out.Files, file)
		out.Key += fmt.Sprintf("%s %d\n", f, n)
	}
	if len(out.Files) == 0 {
		return out, nil
	}
	known, style, err := s.store.ExamStyle(ctx, p.ID)
	if err != nil {
		return out, err
	}
	if known == out.Key {
		out.Style, out.Files = style, nil
	}
	return out, nil
}

// SaveExamStyle merkt sich, was Jarvis aus den Altklausuren gelernt hat.
func (s *StudyService) SaveExamStyle(ctx context.Context, projectID, key, style string) error {
	return s.store.SetExamStyle(ctx, projectID, key, style)
}

// Question liefert die Aufgabe eines Themas mit diesem Text, samt Musterlösung.
func (s *StudyService) Question(ctx context.Context, topicID, question string) (domain.StudyQuestion, error) {
	t, err := s.store.Topic(ctx, topicID)
	if err != nil {
		return domain.StudyQuestion{}, err
	}
	if t.Content != nil {
		for _, q := range t.Content.Questions {
			if q.Question == question {
				return q, nil
			}
		}
	}
	return domain.StudyQuestion{}, fmt.Errorf("%w: die Aufgabe gehört nicht zum gespeicherten Quiz", domain.ErrInvalid)
}

// StudyFile ist eine Datei für Jarvis: Text oder PDF.
type StudyFile struct {
	Text string
	PDF  []byte
}

// StudySource ist der Stoff eines Themas für Jarvis: Text oder PDF.
type StudySource struct {
	Project domain.Project
	Topic   domain.StudyTopic
	Others  []string // Namen der übrigen Themen, zum Einordnen
	StudyFile
}

// Source liest die Datei eines Themas.
func (s *StudyService) Source(ctx context.Context, topicID string) (StudySource, error) {
	t, err := s.store.Topic(ctx, topicID)
	if err != nil {
		return StudySource{}, err
	}
	src := StudySource{Topic: t}
	if src.Project, err = s.projects.Get(ctx, t.ProjectID); err != nil {
		return src, err
	}
	all, err := s.store.Topics(ctx, t.ProjectID)
	if err != nil {
		return src, err
	}
	sortTopics(all)
	for _, o := range all {
		if o.Weight > 0 && o.ID != t.ID {
			name := TopicName(o.Path)
			if o.Content != nil {
				name += " (" + o.Content.Summary + ")"
			}
			src.Others = append(src.Others, name)
		}
	}
	src.StudyFile, err = s.read(t.Path)
	return src, err
}

func (s *StudyService) read(p string) (StudyFile, error) {
	var out StudyFile
	var err error
	if notes.Kind(p) == "md" {
		out.Text, _, err = s.notes.Read(p)
		if err == nil && strings.TrimSpace(out.Text) == "" {
			err = fmt.Errorf("%w: die Notiz ist leer", domain.ErrInvalid)
		}
		if err == nil && len(out.Text) > studyMaxFile {
			err = fmt.Errorf("%w: die Notiz ist zu groß", domain.ErrInvalid)
		}
		return out, err
	}
	f, fi, err := s.notes.Open(p)
	if err != nil {
		return out, err
	}
	defer f.Close()
	if fi.Size() > studyMaxFile {
		return out, fmt.Errorf("%w: das PDF ist größer als 20 MB, bitte in Kapitel aufteilen", domain.ErrInvalid)
	}
	out.PDF, err = io.ReadAll(f)
	return out, err
}

// TopicName ist der Dateiname ohne Endung.
func TopicName(p string) string { return strings.TrimSuffix(path.Base(p), path.Ext(p)) }

// SetContent speichert Überblick und Quiz eines Themas.
func (s *StudyService) SetContent(ctx context.Context, topicID string, c domain.StudyContent) error {
	return s.store.SetContent(ctx, topicID, c)
}

// Finish wertet ein Quiz: neuer Lernstand. Am selben Tag zählt nur das
// erste Quiz, denn beim zweiten Mal sind die Antworten noch frisch.
func (s *StudyService) Finish(ctx context.Context, topicID string, right, total int) (domain.StudyTopic, error) {
	t, err := s.store.Topic(ctx, topicID)
	if err != nil {
		return t, err
	}
	if t.Content == nil || total != len(t.Content.Questions) || right < 0 || right > total {
		return t, fmt.Errorf("%w: das Ergebnis passt nicht zum Quiz", domain.ErrInvalid)
	}
	p, err := s.projects.Get(ctx, t.ProjectID)
	if err != nil {
		return t, err
	}
	if t.LearnedOn == s.today().Format(time.DateOnly) {
		// Der Termin bleibt, aber ein bestandener zweiter Versuch schaltet das Thema frei.
		if m := t.Master(right*100/total, s.today()); m.MasteredOn != t.MasteredOn {
			if err := s.store.SaveState(ctx, m); err != nil {
				return t, err
			}
			t = m
			s.refill(ctx, p)
		}
		return s.beforeExam(p, t), nil
	}
	t = t.After(right*100/total, s.today())
	if err := s.store.SaveState(ctx, t); err != nil {
		return t, err
	}
	s.refill(ctx, p)
	return s.beforeExam(p, t), nil
}
