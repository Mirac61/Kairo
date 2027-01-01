// Package notes verwaltet Notizen als normale Markdown-Dateien in einem Wurzelordner.
// Die Dateien bleiben die Quelle; Kairo speichert nichts davon in SQLite, damit sie
// parallel in VSCodium bearbeitet werden können.
package notes

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"kairo/internal/domain"
)

// Store greift über os.Root zu: Pfade mit ".." und Symlinks, die aus dem
// Wurzelordner hinauszeigen, lehnt schon das Betriebssystem-API ab.
type Store struct {
	root *os.Root
	mu   sync.Mutex // macht Prüfen und Schreiben in Save atomar (zwei Tabs speichern gleichzeitig)
	// idx ist der Rückverweis-Index (idxMu schützt ihn); er wird bei jedem
	// Schreibzugriff verworfen und beim nächsten Backlinks-Aufruf neu gebaut.
	idxMu sync.Mutex
	idx   *backlinkIndex
}

// Node ist ein Eintrag im Dateibaum. Path ist relativ zum Wurzelordner, mit "/".
type Node struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Dir      bool   `json:"dir"`
	Children []Node `json:"children,omitempty"`
}

// Open legt dir an, falls es fehlt, und öffnet es als Wurzelordner.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &Store{root: root}, nil
}

// Close gibt den Wurzelordner frei.
func (s *Store) Close() error { return s.root.Close() }

// Tree listet Ordner, Notizen (.md), PDFs und Bilder; versteckte Einträge (.git, .obsidian, …)
// fehlen. Symlinks auf Ordner werden nicht verfolgt (keine Schleifen).
func (s *Store) Tree() ([]Node, error) { return s.tree(".") }

func (s *Store) tree(dir string) ([]Node, error) {
	entries, err := fs.ReadDir(s.root.FS(), dir)
	if err != nil {
		return nil, mapErr(err)
	}
	var dirs, files []Node
	for _, e := range entries {
		p := path.Join(dir, e.Name())
		switch {
		case strings.HasPrefix(e.Name(), "."):
		case e.IsDir():
			children, err := s.tree(p)
			if err != nil {
				return nil, err
			}
			dirs = append(dirs, Node{Name: e.Name(), Path: p, Dir: true, Children: children})
		case Kind(p) != "" && s.isFile(p):
			files = append(files, Node{Name: e.Name(), Path: p})
		}
	}
	byName := func(a, b Node) int { return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) }
	slices.SortFunc(dirs, byName)
	slices.SortFunc(files, byName)
	return append(dirs, files...), nil
}

// isFile: regulär oder ein Symlink, der innerhalb des Wurzelordners auf eine Datei zeigt.
func (s *Store) isFile(p string) bool {
	fi, err := s.root.Stat(p)
	return err == nil && fi.Mode().IsRegular()
}

// Read liefert Inhalt und Version (mtime) einer Notiz.
func (s *Store) Read(p string) (content, version string, err error) {
	if p, err = checkPath(p, "md"); err != nil {
		return "", "", err
	}
	fi, err := s.root.Stat(p)
	if err != nil {
		return "", "", mapErr(err)
	}
	if !fi.Mode().IsRegular() {
		return "", "", fmt.Errorf("%w: %s ist keine Datei", domain.ErrInvalid, p)
	}
	b, err := s.root.ReadFile(p)
	if err != nil {
		return "", "", mapErr(err)
	}
	return string(b), Version(fi), nil
}

// Save schreibt eine Notiz. Hat sich die Datei seit dem Laden geändert (andere
// Version, auch: inzwischen gelöscht), gibt es domain.ErrConflict, außer bei force.
// Geschrieben wird über eine temporäre Datei und Rename, damit ein Abbruch nie
// eine halbe Notiz hinterlässt (ein Symlink wird dabei durch eine echte Datei ersetzt).
func (s *Store) Save(p, content, version string, force bool) (string, error) {
	return s.save(p, content, version, force, false)
}

// save ist Save; forceSnap legt den Verlaufs-Schnappschuss auch innerhalb der Sperrfrist an (Restore).
func (s *Store) save(p, content, version string, force, forceSnap bool) (string, error) {
	p, err := checkPath(p, "md")
	if err != nil {
		return "", err
	}
	defer s.invalidate()
	s.mu.Lock()
	defer s.mu.Unlock()
	perm := fs.FileMode(0o644)
	switch fi, err := s.root.Stat(p); {
	case err != nil && !errors.Is(err, fs.ErrNotExist):
		return "", mapErr(err)
	case !force && (err != nil || Version(fi) != version):
		return "", fmt.Errorf("%w: %s wurde außerhalb von Kairo geändert", domain.ErrConflict, p)
	case err == nil:
		perm = fi.Mode().Perm()
	}
	if old, err := s.root.ReadFile(p); err == nil && string(old) != content {
		s.snapshot(p, old, forceSnap)
	}
	tmp := path.Join(path.Dir(p), "."+path.Base(p)+".kairo-tmp")
	if err := s.root.WriteFile(tmp, []byte(content), perm); err != nil {
		return "", mapErr(err)
	}
	if err := s.root.Rename(tmp, p); err != nil {
		_ = s.root.Remove(tmp)
		return "", mapErr(err)
	}
	fi, err := s.root.Stat(p)
	if err != nil {
		return "", mapErr(err)
	}
	return Version(fi), nil
}

// CreateFile legt eine leere Notiz an; existiert sie schon: domain.ErrConflict.
func (s *Store) CreateFile(p string) (string, error) {
	p, err := checkPath(p, "md")
	if err != nil {
		return "", err
	}
	defer s.invalidate()
	f, err := s.root.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return "", mapErr(err)
	}
	fi, err := f.Stat()
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return "", mapErr(err)
	}
	return Version(fi), nil
}

// Copy dupliziert eine Datei als "Name Kopie.ext" (bei Bedarf "Name Kopie 2.ext"); nichts wird überschrieben. Nur Dateien, keine Ordner.
func (s *Store) Copy(p string) (string, error) {
	p, err := checkPath(p, "md", "pdf", "image", "code", "excalidraw")
	if err != nil {
		return "", err
	}
	src, err := s.root.Open(p)
	if err != nil {
		return "", mapErr(err)
	}
	defer src.Close()
	if fi, err := src.Stat(); err != nil || !fi.Mode().IsRegular() {
		return "", fmt.Errorf("%w: %s ist keine Datei", domain.ErrInvalid, p)
	}
	defer s.invalidate()
	ext := path.Ext(p)
	base := strings.TrimSuffix(p, ext)
	for i := 1; i < 100; i++ {
		to := base + " Kopie" + ext
		if i > 1 {
			to = fmt.Sprintf("%s Kopie %d%s", base, i, ext)
		}
		dst, err := s.root.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if errors.Is(err, fs.ErrExist) {
			continue
		}
		if err != nil {
			return "", mapErr(err)
		}
		_, err = io.Copy(dst, src)
		if cerr := dst.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			_ = s.root.Remove(to) // halbe Kopie nicht liegen lassen
			return "", mapErr(err)
		}
		return to, nil
	}
	return "", fmt.Errorf("%w: zu viele Kopien von %s", domain.ErrConflict, p)
}

// Mkdir legt einen Ordner an; der übergeordnete Ordner muss existieren.
func (s *Store) Mkdir(p string) error {
	p, err := checkPath(p)
	if err != nil {
		return err
	}
	return mapErr(s.root.Mkdir(p, 0o755))
}

// Move benennt eine Notiz oder einen Ordner um bzw. verschiebt sie; ein vorhandenes Ziel wird nie überschrieben.
func (s *Store) Move(from, to string) error {
	from, err := checkPath(from)
	if err != nil {
		return err
	}
	fi, err := s.root.Lstat(from)
	if err != nil {
		return mapErr(err)
	}
	kinds := []string{Kind(from)} // eine Datei behält ihren Typ
	if fi.IsDir() {
		kinds = nil
	}
	if to, err = checkPath(to, kinds...); err != nil {
		return err
	}
	if to == from {
		return nil
	}
	if fi.IsDir() && strings.HasPrefix(to, from+"/") {
		return fmt.Errorf("%w: ein Ordner kann nicht in sich selbst liegen", domain.ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer s.invalidate()
	// Index vor dem Umbenennen festhalten: er kennt die Verweise auf from, damit andere
	// Notizen ihre [[Links]] mitziehen können.
	var old *backlinkIndex
	if !fi.IsDir() && Kind(from) == "md" {
		old, _ = s.index()
	}
	// Rename ersetzt ein vorhandenes Ziel stillschweigend. Ausnahme: das Ziel ist die Quelle selbst
	// (nur Groß-/Kleinschreibung geändert, auf macOS ohne Unterscheidung der Schreibweise).
	if ti, err := s.root.Lstat(to); err == nil && !os.SameFile(fi, ti) {
		return fmt.Errorf("%w: %s existiert schon", domain.ErrConflict, to)
	}
	if err := s.root.Rename(from, to); err != nil {
		return mapErr(err)
	}
	s.moveHistory(from, to)
	if old == nil {
		return nil
	}
	return s.rewriteLinks(from, to, old)
}

// rewriteLinks ersetzt in den Notizen, die auf from verweisen, den [[Link]] durch den neuen
// Namen/Pfad to. Ein Pfad-Link bekommt den neuen Pfad, ein [[Name]] den neuen Basename; das
// Suffix (#…|…) und ein führendes „!“ bleiben erhalten.
func (s *Store) rewriteLinks(from, to string, idx *backlinkIndex) error {
	fromStem := strings.ToLower(strings.TrimSuffix(from, ".md"))
	toStem := strings.TrimSuffix(to, ".md")
	newBase := path.Base(toStem)
	for _, src := range idx.backlinks[fromStem] {
		q := src.Path
		b, err := s.root.ReadFile(q)
		if err != nil {
			continue
		}
		fi, err := s.root.Stat(q)
		if err != nil {
			continue
		}
		dir := path.Dir(q)
		if dir == "." {
			dir = ""
		}
		changed := false
		newText := wikiLinkFull.ReplaceAllStringFunc(string(b), func(match string) string {
			m := wikiLinkFull.FindStringSubmatch(match)
			name := strings.TrimSpace(m[2])
			if !strings.EqualFold(resolveTarget(name, dir, idx.stems, idx.byBase), from) {
				return match
			}
			changed = true
			newName := newBase
			if strings.Contains(name, "/") {
				newName = toStem
			}
			return m[1] + "[[" + newName + m[3] + "]]"
		})
		if changed {
			if err := s.root.WriteFile(q, []byte(newText), fi.Mode().Perm()); err != nil {
				return mapErr(err)
			}
		}
	}
	return nil
}

// Open öffnet ein PDF, Bild, Code oder eine Zeichnung zum Ausliefern.
func (s *Store) Open(p string) (*os.File, fs.FileInfo, error) {
	p, err := checkPath(p, "pdf", "image", "code", "excalidraw")
	if err != nil {
		return nil, nil, err
	}
	f, err := s.root.Open(p)
	if err != nil {
		return nil, nil, mapErr(err)
	}
	fi, err := f.Stat()
	if err == nil && !fi.Mode().IsRegular() {
		err = fmt.Errorf("%w: %s ist keine Datei", domain.ErrInvalid, p)
	}
	if err != nil {
		f.Close()
		return nil, nil, mapErr(err)
	}
	return f, fi, nil
}

// Upload legt ein PDF, Bild, Code oder eine Zeichnung an; existiert es schon: domain.ErrConflict.
// Bricht das Schreiben ab, wird die halbe Datei wieder gelöscht.
func (s *Store) Upload(p string, r io.Reader) error {
	p, err := checkPath(p, "pdf", "image", "code", "excalidraw")
	if err != nil {
		return err
	}
	f, err := s.root.OpenFile(p, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return mapErr(err)
	}
	_, err = io.Copy(f, r)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = s.root.Remove(p)
		return mapErr(err)
	}
	return nil
}

// Replace ersetzt ein PDF, Bild oder eine Zeichnung (nach dem Bearbeiten in Kairo). Die alte Fassung
// landet in .trash/Fassungen/ (nach VersionsMaxAge gelöscht, siehe PruneVersions), damit sich Zeichnungen rückgängig machen lassen. Wie bei Save gibt
// es domain.ErrConflict, wenn sich die Datei seit dem Laden geändert hat, außer bei force.
func (s *Store) Replace(p string, r io.Reader, version string, force bool) (string, error) {
	p, err := checkPath(p, "pdf", "image", "excalidraw")
	if err != nil {
		return "", err
	}
	tmp := path.Join(path.Dir(p), "."+path.Base(p)+".kairo-tmp")
	f, err := s.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return "", mapErr(err)
	}
	_, err = io.Copy(f, r)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = s.root.Remove(tmp)
		return "", mapErr(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	fi, err := s.root.Stat(p)
	switch {
	case err != nil:
		err = mapErr(err)
	case !force && Version(fi) != version:
		err = fmt.Errorf("%w: %s wurde außerhalb von Kairo geändert", domain.ErrConflict, p)
	default:
		_ = s.root.Chmod(tmp, fi.Mode().Perm())
		if _, err = s.trashTo(p, Versions); err == nil {
			err = mapErr(s.root.Rename(tmp, p))
		}
	}
	if err != nil {
		_ = s.root.Remove(tmp)
		return "", err
	}
	if fi, err = s.root.Stat(p); err != nil {
		return "", mapErr(err)
	}
	return Version(fi), nil
}

// Trash ist der Ordner für gelöschte Notizen; als versteckter Ordner fehlt er im Baum.
const Trash = ".trash"

// Versions nimmt die alten Fassungen auf, die Replace ersetzt. Nur sie löscht PruneVersions;
// gelöschte Notizen in .trash bleiben: die eingebauten Backups sichern nur die Datenbank.
const Versions = Trash + "/Fassungen"

// VersionsMaxAge ist die Aufbewahrung alter Fassungen.
const VersionsMaxAge = 30 * 24 * time.Hour

// trashStamp beginnt jeden Namen in .trash; danach richtet sich das Alter, nicht nach mtime,
// denn Rename behält die Änderungszeit der Datei.
const trashStamp = "20060102-150405"

// Delete verschiebt eine Notiz oder einen Ordner (mit Inhalt) nach .trash/, mit Zeitstempel im Namen.
// Wiederherstellen geht von Hand im Finder oder in VSCodium.
func (s *Store) Delete(p string) (string, error) {
	p, err := checkPath(p)
	if err != nil {
		return "", err
	}
	if _, err := s.root.Lstat(p); err != nil {
		return "", mapErr(err)
	}
	defer s.invalidate()
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.trash(p)
}

// Untrash holt from (".trash/<Name>", wie Delete es nennt) nach to zurück, für „Rückgängig“; ein vorhandenes Ziel wird nie überschrieben.
func (s *Store) Untrash(from, to string) error {
	name, ok := strings.CutPrefix(from, Trash+"/")
	if !ok || name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
		return fmt.Errorf("%w: %s liegt nicht in %s", domain.ErrInvalid, from, Trash)
	}
	to, err := checkPath(to)
	if err != nil {
		return err
	}
	if _, err := s.root.Lstat(from); err != nil {
		return mapErr(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer s.invalidate()
	if _, err := s.root.Lstat(to); err == nil {
		return fmt.Errorf("%w: %s existiert schon", domain.ErrConflict, to)
	}
	return mapErr(s.root.Rename(from, to))
}

// trash verschiebt p nach .trash/; der Aufrufer hält s.mu.
func (s *Store) trash(p string) (string, error) { return s.trashTo(p, Trash) }

// trashTo verschiebt p nach dir (Trash oder Versions), mit Zeitstempel vorn im Namen.
func (s *Store) trashTo(p, dir string) (string, error) {
	if err := s.root.MkdirAll(dir, 0o755); err != nil {
		return "", mapErr(err)
	}
	stamp := time.Now().Format(trashStamp)
	dest := path.Join(dir, stamp+" "+path.Base(p))
	for i := 2; ; i++ { // zweimal dasselbe in einer Sekunde gelöscht
		if _, err := s.root.Lstat(dest); errors.Is(err, fs.ErrNotExist) {
			break
		}
		dest = path.Join(dir, fmt.Sprintf("%s %d %s", stamp, i, path.Base(p)))
	}
	return dest, mapErr(s.root.Rename(p, dest))
}

// PruneVersions löscht alte Fassungen in .trash/Fassungen, die vor now-maxAge ersetzt wurden.
// Einträge ohne lesbaren Zeitstempel bleiben liegen. n ist die Zahl der gelöschten.
func (s *Store) PruneVersions(now time.Time, maxAge time.Duration) (n int, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entries, err := fs.ReadDir(s.root.FS(), Versions)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, mapErr(err)
	}
	cut := now.Add(-maxAge)
	var errs []error
	for _, e := range entries {
		at, perr := time.ParseInLocation(trashStamp, e.Name()[:min(len(trashStamp), len(e.Name()))], time.Local)
		if perr != nil || !at.Before(cut) {
			continue
		}
		if err := s.root.RemoveAll(path.Join(Versions, e.Name())); err != nil {
			errs = append(errs, err)
			continue
		}
		n++
	}
	return n, errors.Join(errs...)
}

// Backlink ist eine Notiz, die per [[…]] auf eine andere verweist; Snippet ist die erste Zeile mit dem Verweis.
type Backlink struct {
	Path    string `json:"path"`
	Title   string `json:"title"`
	Snippet string `json:"snippet"`
}

// wikilink: [[Name]], [[Name|Alias]], [[Name#Überschrift]] (auch als ![[Name]]); Gruppe 1 ist der Name.
var wikilink = regexp.MustCompile(`\[\[([^\[\]|#\n]+)(?:[#|][^\[\]\n]*)?\]\]`)

// wikiLinkFull erfasst einen ganzen Wikilink samt optionalem „!“ und Suffix (#…|…), damit
// das Umschreiben beim Umbenennen den Namen austauscht und den Rest behält.
var wikiLinkFull = regexp.MustCompile(`(!?)\[\[([^\[\]|#\n]+)((?:[#|][^\[\]\n]*)?)\]\]`)

// resolveTarget löst ein [[…]]-Ziel zu einem Notizpfad auf (wie resolveNote im Frontend):
// ein Pfad (mit „/“) muss exakt passen, ein bloßer Name zuerst neben dir, sonst der kürzeste Pfad.
// "" = kein Treffer. stems: klein geschriebener Pfad ohne .md → Pfad; byBase: kleiner Basename → kürzester Pfad.
func resolveTarget(name, dir string, stems, byBase map[string]string) string {
	want := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(name), ".md"))
	if want == "" {
		return ""
	}
	if v, ok := stems[want]; ok {
		return v
	}
	if dir != "" {
		if v, ok := stems[path.Join(dir, want)]; ok {
			return v
		}
	}
	return byBase[path.Base(want)]
}

// backlinkIndex ist der aufgelöste Rückverweis-Index: für jede Zielnotiz die Quellen, die per
// [[…]] auf sie verweisen. stems/byBase dienen der Auflösung von [[Name]].
type backlinkIndex struct {
	stems     map[string]string
	byBase    map[string]string
	backlinks map[string][]Backlink // Schlüssel: kleiner Pfad ohne .md
}

// invalidate verwirft den Index (nach dem Speichern, Umbenennen oder Löschen).
func (s *Store) invalidate() {
	s.idxMu.Lock()
	s.idx = nil
	s.idxMu.Unlock()
}

// index liefert den Index und baut ihn bei Bedarf. Nicht unter s.mu aufrufen (er liest den
// ganzen Ordner), damit Schreiben nicht blockiert.
func (s *Store) index() (*backlinkIndex, error) {
	s.idxMu.Lock()
	defer s.idxMu.Unlock()
	if s.idx != nil {
		return s.idx, nil
	}
	idx, err := s.rebuildIndex()
	if err != nil {
		return nil, err
	}
	s.idx = idx
	return idx, nil
}

// rebuildIndex liest alle Notizen einmal und baut Stämme und Rückverweise auf.
func (s *Store) rebuildIndex() (*backlinkIndex, error) {
	idx := &backlinkIndex{stems: map[string]string{}, byBase: map[string]string{}, backlinks: map[string][]Backlink{}}
	var notes []string
	err := fs.WalkDir(s.root.FS(), ".", func(q string, d fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return err
		case q != "." && strings.HasPrefix(d.Name(), "."):
			if d.IsDir() {
				return fs.SkipDir // .trash, .obsidian, …
			}
			return nil
		case d.IsDir() || Kind(q) != "md":
			return nil
		}
		notes = append(notes, q)
		idx.stems[strings.ToLower(strings.TrimSuffix(q, ".md"))] = q
		base := strings.ToLower(strings.TrimSuffix(path.Base(q), path.Ext(q)))
		if cur, ok := idx.byBase[base]; !ok || len(q) < len(cur) {
			idx.byBase[base] = q
		}
		return nil
	})
	if err != nil {
		return nil, mapErr(err)
	}
	for _, q := range notes {
		b, err := s.root.ReadFile(q)
		if err != nil {
			continue // unlesbar oder inzwischen gelöscht: kein Rückverweis
		}
		text := string(b)
		dir := path.Dir(q)
		if dir == "." {
			dir = ""
		}
		for _, m := range wikilink.FindAllStringSubmatchIndex(text, -1) {
			target := strings.TrimSpace(text[m[2]:m[3]])
			resolved := resolveTarget(target, dir, idx.stems, idx.byBase)
			if resolved == "" || strings.EqualFold(resolved, q) {
				continue // kein Ziel oder ein Verweis auf sich selbst
			}
			start := strings.LastIndexByte(text[:m[0]], '\n') + 1
			end := len(text)
			if i := strings.IndexByte(text[m[1]:], '\n'); i >= 0 {
				end = m[1] + i
			}
			snippet := []rune(strings.TrimSpace(text[start:end]))
			if len(snippet) > 160 {
				snippet = append(snippet[:160], '…')
			}
			key := strings.ToLower(strings.TrimSuffix(resolved, ".md"))
			idx.backlinks[key] = append(idx.backlinks[key], Backlink{Path: q, Title: strings.TrimSuffix(path.Base(q), path.Ext(q)), Snippet: string(snippet)})
			break
		}
	}
	for k := range idx.backlinks {
		slices.SortFunc(idx.backlinks[k], func(a, b Backlink) int { return strings.Compare(strings.ToLower(a.Path), strings.ToLower(b.Path)) })
	}
	return idx, nil
}

// Backlinks liefert alle Notizen, die per [[…]] auf p verweisen (aus dem Index).
func (s *Store) Backlinks(p string) ([]Backlink, error) {
	p, err := checkPath(p, "md")
	if err != nil {
		return nil, err
	}
	idx, err := s.index()
	if err != nil {
		return nil, err
	}
	out := idx.backlinks[strings.ToLower(strings.TrimSuffix(p, ".md"))]
	if out == nil {
		out = []Backlink{}
	}
	return out, nil
}

// checkPath lässt nur relative Pfade ohne ".." und ohne versteckte Teile zu;
// sind kinds angegeben, muss Kind(p) einer davon sein.
func checkPath(p string, kinds ...string) (string, error) {
	if !filepath.IsLocal(p) || p == "." || path.Clean(p) != p {
		return "", fmt.Errorf("%w: Pfad %q nicht erlaubt", domain.ErrInvalid, p)
	}
	for part := range strings.SplitSeq(p, "/") {
		if strings.HasPrefix(part, ".") {
			return "", fmt.Errorf("%w: versteckte Pfade (%q) nicht erlaubt", domain.ErrInvalid, p)
		}
	}
	if kinds != nil && !slices.Contains(kinds, Kind(p)) {
		return "", fmt.Errorf("%w: Dateityp von %q nicht erlaubt", domain.ErrInvalid, p)
	}
	return p, nil
}

// Kind ist der Dateityp, den Kairo im Notizordner zeigt: "md", "pdf", "image",
// "code" (C/C++ und Makefiles aus Vorlesungen, nur zum Ansehen), "excalidraw"
// (Zeichnung als JSON wie bei excalidraw.com) oder "" (alles andere bleibt unsichtbar). SVG fehlt, weil es Skript enthalten kann.
func Kind(p string) string {
	switch strings.ToLower(path.Ext(p)) {
	case ".md":
		return "md"
	case ".pdf":
		return "pdf"
	case ".png", ".jpg", ".jpeg", ".gif", ".webp":
		return "image"
	case ".excalidraw":
		return "excalidraw"
	case ".c", ".h", ".cc", ".cpp", ".cxx", ".hh", ".hpp", ".hxx":
		return "code"
	}
	if base := strings.ToLower(path.Base(p)); base == "makefile" || strings.HasPrefix(base, "makefile.") {
		return "code"
	}
	return ""
}

// Version ist die mtime in Nanosekunden, als String (passt sonst nicht exakt in JS-Zahlen).
func Version(fi fs.FileInfo) string { return strconv.FormatInt(fi.ModTime().UnixNano(), 10) }

// mapErr übersetzt Dateisystemfehler in Domain-Fehler. Alles Übrige, vor allem
// "path escapes from parent" von os.Root (Symlink nach außen), gilt als ungültige Eingabe.
func mapErr(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("%w: %v", domain.ErrNotFound, err)
	case errors.Is(err, fs.ErrExist):
		return fmt.Errorf("%w: existiert schon", domain.ErrConflict)
	default:
		return fmt.Errorf("%w: %v", domain.ErrInvalid, err)
	}
}
