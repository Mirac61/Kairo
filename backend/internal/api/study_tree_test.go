package api

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"kairo/internal/domain"
	"kairo/internal/notes"
	"kairo/internal/repository"
	"kairo/internal/service"
)

func TestStudyTree(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	for _, f := range []string{"AlgoDat/K1.md", "AlgoDat/K2.md", "AlgoDat/K3.md"} {
		p := filepath.Join(dir, f)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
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
	study := service.NewStudyService(repository.NewStudyRepository(db), store, projects, time.UTC, clock)
	p, err := projects.Create(ctx, service.CreateProjectInput{Name: "AlgoDat", Kind: domain.KindModule, NotesFolder: "AlgoDat"})
	if err != nil {
		t.Fatal(err)
	}
	if err := study.SetWeight(ctx, p.ID, []string{"AlgoDat/K1.md", "AlgoDat/K2.md", "AlgoDat/K3.md"}, 1); err != nil {
		t.Fatal(err)
	}
	chosen := func() []domain.StudyTopic {
		_, ts, err := study.Chosen(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		return ts
	}
	ts := chosen()
	a, b := ts[0].ID, ts[1].ID
	if err := study.SetRequires(ctx, b, []string{a}); err != nil {
		t.Fatal(err)
	}
	for name, bad := range map[string][]string{"Kreis": {b}, "selbst": {a}, "fremd": {"nix"}} {
		if err := study.SetRequires(ctx, a, bad); !errors.Is(err, domain.ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}

	// Unbrauchbare Vorschläge ändern nichts.
	if err := study.ApplySuggestion(ctx, p.ID, chosen(), [][2]int{{1, 1}, {9, 1}, {0, 2}}); !errors.Is(err, domain.ErrInvalid) {
		t.Errorf("leerer Vorschlag: %v", err)
	}
	if !slices.Equal(chosen()[1].Requires, []string{a}) {
		t.Error("bisherige Voraussetzung ging verloren")
	}
	// 3←2←1 bleibt, die Kante 1←3 würde den Kreis schließen.
	if err := study.ApplySuggestion(ctx, p.ID, chosen(), [][2]int{{2, 1}, {3, 2}, {1, 3}}); err != nil {
		t.Fatal(err)
	}
	ts = chosen()
	if len(ts[0].Requires) != 0 || !slices.Equal(ts[2].Requires, []string{b}) {
		t.Errorf("Kanten: %v %v", ts[0].Requires, ts[2].Requires)
	}

	// Zweiter Versuch am selben Tag schaltet frei, ohne den Termin zu ändern.
	q := domain.StudyQuestion{Question: "Q", Correct: "A", Wrong: []string{"B", "C"}}
	if err := study.SetContent(ctx, a, domain.StudyContent{Overview: "o", Questions: []domain.StudyQuestion{q}}); err != nil {
		t.Fatal(err)
	}
	first, err := study.Finish(ctx, a, 0, 1)
	if err != nil || first.MasteredOn != "" {
		t.Fatalf("durchgefallen: %q %v", first.MasteredOn, err)
	}
	second, err := study.Finish(ctx, a, 1, 1)
	if err != nil || second.MasteredOn != "2027-01-04" || second.State.Due != first.State.Due {
		t.Fatalf("zweiter Versuch: %+v %v", second, err)
	}
	if got := chosen()[0].MasteredOn; got != "2027-01-04" {
		t.Errorf("nicht gespeichert: %q", got)
	}

	// Der Vorschlag über den Router: eine gute Kante, eine, die den Kreis schließt.
	answer := `{"id":"m","type":"message","role":"assistant","model":"x","stop_reason":"end_turn","usage":{"input_tokens":10,"output_tokens":10},"content":[{"type":"text","text":"{\"edges\":[{\"topic\":2,\"requires\":3},{\"topic\":3,\"requires\":2}]}"}]}`
	jarvis := &Assistant{Model: &fakeModel{script: []string{answer}}, ModelID: "test", Log: repository.NewAssistantLogRepository(db), DailyTokens: 1000, Location: time.UTC, Now: clock}
	h := NewTestRouter(8742, testToken, "dev", http.NotFoundHandler(), Services{Projects: projects, Study: study, Assistant: jarvis})
	r := httptest.NewRequest("POST", "http://127.0.0.1:8742/api/study/"+p.ID+"/suggest", nil)
	r.Header.Set("Authorization", "Bearer "+testToken)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusNoContent {
		t.Fatalf("suggest: %d %s", w.Code, w.Body)
	}
	ts = chosen()
	if !slices.Equal(ts[1].Requires, []string{ts[2].ID}) || len(ts[2].Requires) != 0 {
		t.Errorf("Vorschlag: %v %v", ts[1].Requires, ts[2].Requires)
	}
}
