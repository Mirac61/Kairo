package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"kairo/internal/domain"
	"kairo/internal/notes"
	"kairo/internal/repository"
	"kairo/internal/service"
)

func TestStudyFlow(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	write := func(name, content string) {
		t.Helper()
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("AlgoDat/Skript/K10.md", "Graphen")
	write("AlgoDat/Skript/K2.pdf", "%PDF-1.4 test")
	write("AlgoDat/Skript/code.cpp", "int main(){}")
	write("AlgoDatX/fremd.md", "x")
	store, err := notes.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	db, err := repository.Open(ctx, filepath.Join(t.TempDir(), "k.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	now := time.Date(2027, 1, 4, 10, 0, 0, 0, time.UTC)
	clock := func() time.Time { return now }
	tasks := service.NewTaskService(repository.NewTaskRepository(db), clock).WithLocation(time.UTC)
	projects := service.NewProjectService(repository.NewProjectRepository(db), clock)
	study := service.NewStudyService(repository.NewStudyRepository(db), store, projects, time.UTC, clock)

	q := `{"question":"Q","correct":"A","wrong":["B","C","D"],"explanation":"weil"}`
	quiz, _ := json.Marshal(`{"summary":"S","overview":"Hallo ![x](http://boese.example/p.png) <img src=x> $a<b$ vector<int>","questions":[` + q + `,` + q + `,` + q + `,{"question":"kaputt","correct":"A","wrong":["A"],"explanation":""}],"figures":[{"page":1,"label":"Wurzel","question":"Wie heißt der oberste Knoten?","explanation":"e"},{"page":1,"label":"Blatt","question":"Wie heißt der oberste Knoten?","explanation":"doppelt"},{"page":0,"label":"Ast","question":"Ohne Seite?","explanation":""},{"page":2,"label":"Kante","question":"Was ist eine Kante?","explanation":"verrät sich"}]}`)
	good := `{"id":"m","type":"message","role":"assistant","model":"x","stop_reason":"end_turn","usage":{"input_tokens":100,"output_tokens":10},"content":[{"type":"thinking","thinking":"","signature":"s"},{"type":"text","text":` + string(quiz) + `}]}`
	model := &fakeModel{script: []string{good, strings.Replace(good, "end_turn", "max_tokens", 1)}}
	jarvis := &Assistant{Model: model, ModelID: "test", Log: repository.NewAssistantLogRepository(db), DailyTokens: 1000, Location: time.UTC, Now: clock}
	router := func(a *Assistant) http.Handler {
		return NewTestRouter(8742, testToken, "dev", http.NotFoundHandler(), Services{Projects: projects, Tasks: tasks, Study: study, Assistant: a})
	}
	h := router(jarvis)
	call := func(h http.Handler, method, path, body string, want int, dst any) {
		t.Helper()
		r := httptest.NewRequest(method, "http://127.0.0.1:8742/api"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+testToken)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: %d %s, want %d", method, path, w.Code, w.Body, want)
		}
		if dst != nil {
			if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
				t.Fatal(err)
			}
		}
	}

	var p struct{ ID string }
	call(h, "POST", "/projects", `{"name":"AlgoDat","kind":"MODULE","exam_date":"2027-01-20","notes_folder":"/AlgoDat/","study_priority":"HIGH","study_mode":"MEMORIZE"}`, 201, &p)
	call(h, "PATCH", "/projects/"+p.ID, `{"notes_folder":"../geheim"}`, 400, nil)
	call(h, "PATCH", "/projects/"+p.ID, `{"study_priority":"URGENT"}`, 400, nil)

	type topic struct {
		ID, Name, Due string
		Content       *domain.StudyContent
	}
	var s struct {
		Topics []topic
		Files  []string
	}
	call(h, "GET", "/study/"+p.ID, "", 200, &s)
	if len(s.Topics) != 0 || strings.Join(s.Files, " ") != "AlgoDat/Skript/K2.pdf AlgoDat/Skript/K10.md" {
		t.Fatalf("Auswahl = %+v", s)
	}
	call(h, "PUT", "/study/"+p.ID+"/topics", `{"paths":["AlgoDatX/fremd.md"],"weight":1}`, 400, nil)
	call(h, "PUT", "/study/"+p.ID+"/topics", `{"paths":["AlgoDat/Skript/K2.pdf","AlgoDat/Skript/K10.md"],"weight":1}`, 204, nil)
	call(h, "GET", "/study/"+p.ID, "", 200, &s)
	if len(s.Topics) != 2 || s.Topics[0].Name != "K2" || len(s.Files) != 0 {
		t.Fatalf("nach Auswahl = %+v", s)
	}
	// Themen legen keine Aufgaben an: Lernzeiten plant der Nutzer selbst.
	if ts, err := tasks.List(ctx, domain.TaskFilter{}); err != nil || len(ts) != 0 {
		t.Fatalf("Aufgaben = %v, %v", ts, err)
	}
	id := s.Topics[0].ID
	call(h, "POST", "/study/topics/"+id+"/result", `{"right":1,"total":3}`, 400, nil) // noch kein Quiz
	call(router(nil), "POST", "/study/topics/"+id+"/generate", "", 503, nil)
	var c domain.StudyContent
	call(h, "POST", "/study/topics/"+id+"/generate", "", 200, &c)
	if len(c.Questions) != 4 || c.Questions[3].Page != 1 || c.Questions[3].Correct != "Wurzel" || strings.Contains(c.Overview, "![") || strings.Contains(c.Overview, "<img") || !strings.Contains(c.Overview, "$a<b$ vector<int>") {
		t.Fatalf("Inhalt = %+v", c)
	}
	sent, _ := json.Marshal(model.calls[0])
	for _, want := range []string{`"application/pdf"`, `"json_schema"`, "Auswendiglernen", "K10"} {
		if !strings.Contains(string(sent), want) {
			t.Errorf("Anfrage ohne %s", want)
		}
	}
	if len(model.calls[0].Tools) != 0 {
		t.Error("Quiz-Anfrage darf keine Tools haben")
	}
	call(h, "POST", "/study/topics/"+id+"/generate", "", 503, nil) // abgeschnitten: altes Quiz bleibt

	var after topic
	call(h, "POST", "/study/topics/"+id+"/result", `{"right":1,"total":4}`, 200, &after)
	if after.Due != "2027-01-05" || after.Content == nil {
		t.Fatalf("nach Quiz = %+v", after)
	}
	// Dasselbe Quiz gleich noch einmal, jetzt alles richtig: Der Termin bleibt morgen.
	call(h, "POST", "/study/topics/"+id+"/result", `{"right":4,"total":4}`, 200, &after)
	if after.Due != "2027-01-05" {
		t.Fatalf("zweites Quiz am selben Tag = %+v", after)
	}
	now = now.AddDate(0, 0, 1)
	call(h, "POST", "/study/topics/"+id+"/result", `{"right":4,"total":4}`, 200, &after)
	if after.Due <= "2027-01-05" {
		t.Fatalf("Quiz am nächsten Tag = %+v", after)
	}
	call(h, "PUT", "/study/"+p.ID+"/topics", `{"paths":["AlgoDat/Skript/K2.pdf","AlgoDat/Skript/K10.md"],"weight":0}`, 204, nil)
	call(h, "GET", "/study/"+p.ID, "", 200, &s)
	if len(s.Topics) != 0 || len(s.Files) != 2 {
		t.Fatalf("nach Weglassen = %+v", s)
	}
}

// Die Prüfung hebt das Limit neuer Karten so weit an, dass alle vor den Wiederholungstagen dran waren.
func TestExamRaisesNewCards(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "AlgoDat", "Skript"), 0o755); err != nil {
		t.Fatal(err)
	}
	var lines strings.Builder
	for i := range 100 {
		fmt.Fprintf(&lines, "F%d :: A\n", i)
	}
	if err := os.WriteFile(filepath.Join(dir, "AlgoDat", "Skript", "k.md"), []byte(lines.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	store, err := notes.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	db, err := repository.Open(ctx, filepath.Join(t.TempDir(), "k.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	clock := func() time.Time { return time.Date(2027, 1, 4, 10, 0, 0, 0, time.UTC) }
	tasks := service.NewTaskService(repository.NewTaskRepository(db), clock).WithLocation(time.UTC)
	projects := service.NewProjectService(repository.NewProjectRepository(db), clock)
	study := service.NewStudyService(repository.NewStudyRepository(db), store, projects, time.UTC, clock)
	cards := service.NewCardService(store, repository.NewCardRepository(db), time.UTC, clock).WithExams(study.Exams)
	due := func() []service.CardView {
		t.Helper()
		cs, err := cards.Due(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return cs
	}
	if n := len(due()); n != service.NewPerDay {
		t.Fatalf("ohne Prüfung = %d", n)
	}
	h := NewTestRouter(8742, testToken, "dev", http.NotFoundHandler(), Services{Projects: projects, Tasks: tasks, Study: study, Cards: cards})
	// 5 Tage bis zur Prüfung: 4 Lerntage, also 25 neue Karten am Tag.
	rec := call(h, "POST", "/api/projects", `{"name":"AuD","kind":"MODULE","exam_date":"2027-01-09","notes_folder":"AlgoDat"}`)
	if rec.Code != 201 {
		t.Fatalf("Modul = %d %s", rec.Code, rec.Body)
	}
	cs := due()
	if len(cs) != 25 {
		t.Fatalf("mit Prüfung = %d", len(cs))
	}
	for _, c := range cs[:10] { // begonnene Karten verkleinern das Limit von heute nicht
		if _, err := cards.Review(ctx, c.Key, domain.GradeGood); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(due()); n != 15 {
		t.Fatalf("nach 10 Karten = %d", n)
	}
	if err := cards.SetDeckLimit(ctx, "AlgoDat", 12); err != nil { // ein eigenes Limit gewinnt
		t.Fatal(err)
	}
	if n := len(due()); n != 2 {
		t.Fatalf("mit eigenem Limit = %d", n)
	}
}

// Was gut sitzt, käme erst nach der Prüfung wieder: Thema und Karte rücken davor, auch bei Karten aus Uni/<Fach>.
func TestLastReviewBeforeExam(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "Uni", "AuD"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "Uni", "AuD", "k.md"), []byte("F :: A\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	store, err := notes.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	db, err := repository.Open(ctx, filepath.Join(t.TempDir(), "k.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	clock := func() time.Time { return time.Date(2027, 1, 4, 10, 0, 0, 0, time.UTC) }
	projects := service.NewProjectService(repository.NewProjectRepository(db), clock)
	topics := repository.NewStudyRepository(db)
	study := service.NewStudyService(topics, store, projects, time.UTC, clock)
	cards := service.NewCardService(store, repository.NewCardRepository(db), time.UTC, clock).WithExams(study.Exams)
	h := NewTestRouter(8742, testToken, "dev", http.NotFoundHandler(), Services{Projects: projects, Study: study, Cards: cards})
	var p struct{ ID string }
	rec := call(h, "POST", "/api/projects", `{"name":"AlgoDat","kind":"MODULE","exam_date":"2027-02-01","notes_folder":"Uni/AuD"}`)
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil || rec.Code != 201 {
		t.Fatalf("Modul = %d %s", rec.Code, rec.Body)
	}
	lastWeek := func(due string) bool { return due >= "2027-01-25" && due <= "2027-01-31" }

	for range 3 { // dreimal „Leicht“: 4, 14, dann rund 50 Tage
		if _, err := cards.Review(ctx, domain.CardKey("F"), domain.GradeEasy); err != nil {
			t.Fatal(err)
		}
	}
	card := func() service.CardView {
		t.Helper()
		cs, err := cards.All(ctx)
		if err != nil || len(cs) != 1 {
			t.Fatalf("Karten = %v, %v", cs, err)
		}
		return cs[0]
	}
	if c := card(); !lastWeek(c.State.Due) || c.State.Interval < 40 || c.Intervals[3] < 21 || c.Intervals[3] > 27 {
		t.Errorf("Karte = %+v", c)
	}

	if err := study.SetWeight(ctx, p.ID, []string{"Uni/AuD/k.md"}, 1); err != nil {
		t.Fatal(err)
	}
	ts, err := topics.Topics(ctx, p.ID)
	if err != nil || len(ts) != 1 {
		t.Fatalf("Themen = %v, %v", ts, err)
	}
	if err := study.SetContent(ctx, ts[0].ID, domain.StudyContent{Questions: make([]domain.StudyQuestion, 1)}); err != nil {
		t.Fatal(err)
	}
	ts[0].State = domain.CardState{Due: "2027-01-04", Interval: 20, Ease: 2.5, Reps: 3}
	if err := topics.SaveState(ctx, ts[0]); err != nil {
		t.Fatal(err)
	}
	done, err := study.Finish(ctx, ts[0].ID, 1, 1)
	if err != nil || !lastWeek(done.State.Due) {
		t.Errorf("nach Quiz = %+v, %v", done.State, err)
	}
	if s, err := study.Get(ctx, p.ID); err != nil || s.Topics[0].State.Due != done.State.Due {
		t.Errorf("Lernseite = %+v, %v", s.Topics, err)
	}

	// Ohne Prüfung gilt wieder der normale Termin.
	if rec := call(h, "PATCH", "/api/projects/"+p.ID, `{"exam_date":""}`); rec.Code != 200 {
		t.Fatalf("Prüfung entfernen = %d %s", rec.Code, rec.Body)
	}
	if c := card(); c.State.Due < "2027-02-01" {
		t.Errorf("Karte ohne Prüfung = %+v", c.State)
	}
}

// Liegen alle Fächer unter Uni/, dürfen sich die Module kein Kartenfach teilen.
func TestStudyDeck(t *testing.T) {
	for folder, want := range map[string]string{"": "AuD", "AlgoDat": "AlgoDat", "Uni/AlgoDat": "AuD"} {
		if got := service.StudyDeck(domain.Project{Name: "AuD", NotesFolder: folder}); got != want {
			t.Errorf("%q = %q, erwartet %q", folder, got, want)
		}
	}
}
