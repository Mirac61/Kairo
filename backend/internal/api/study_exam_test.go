package api

import (
	"context"
	"encoding/json"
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

// Aufgaben zum Eintippen: Klausurprofil einmal lesen und merken, Aufgaben übernehmen, Lösung bewerten.
func TestStudyTasksFromOldExams(t *testing.T) {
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
	write("AuD/K1.md", "Graphen")
	write("AuD/14 Prüfungsvorbereitung.md", "keine Klausur")
	write("AuD/Pruefungen/Muster_A.md", "nur Aufgaben")
	write("AuD/Pruefungen/Muster_A_l.md", "mit Loesung")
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
	p, err := projects.Create(ctx, service.CreateProjectInput{Name: "AuD", Kind: domain.KindModule, NotesFolder: "AuD"})
	if err != nil {
		t.Fatal(err)
	}
	if err := study.SetWeight(ctx, p.ID, []string{"AuD/K1.md"}, 1); err != nil {
		t.Fatal(err)
	}
	s, err := study.Get(ctx, p.ID)
	if err != nil || len(s.Exams) != 1 || s.Exams[0] != "AuD/Pruefungen/Muster_A_l.md" {
		t.Fatalf("Altklausuren = %v, %v", s.Exams, err)
	}

	answer := func(text string) string {
		b, _ := json.Marshal(text)
		return `{"id":"m","type":"message","role":"assistant","model":"x","stop_reason":"end_turn","usage":{"input_tokens":1,"output_tokens":1},"content":[{"type":"text","text":` + string(b) + `}]}`
	}
	q := `{"question":"Q","correct":"A","wrong":["B","C","D"],"explanation":"weil"}`
	quiz := answer(`{"summary":"S","overview":"O","questions":[` + q + `,` + q + `,` + q + `],"tasks":[{"question":"Rechne","solution":"42","explanation":"![x](y)"},{"question":"","solution":"1","explanation":""}]}`)
	model := &fakeModel{script: []string{answer(`{"style":"Begründen Sie kurz."}`), quiz, quiz, answer(`{"feedback":"Passt.","right":true}`)}}
	jarvis := &Assistant{Model: model, ModelID: "test", Log: repository.NewAssistantLogRepository(db), DailyTokens: 1000, Location: time.UTC, Now: clock}
	h := NewTestRouter(8742, testToken, "dev", http.NotFoundHandler(), Services{Projects: projects, Study: study, Assistant: jarvis})
	post := func(path, body string, want int, dst any) {
		t.Helper()
		r := httptest.NewRequest("POST", "http://127.0.0.1:8742/api/study/topics/"+s.Topics[0].ID+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+testToken)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		if dst != nil {
			if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
				t.Fatal(err)
			}
		}
	}
	var c domain.StudyContent
	post("/generate", "", 200, &c)
	if n := len(c.Questions); n != 4 || c.Questions[3].Wrong == nil || len(c.Questions[3].Wrong) != 0 || strings.Contains(c.Questions[3].Explanation, "![") || !c.ExamStyle {
		t.Fatalf("Inhalt = %+v", c)
	}
	sent := func(i int) string { b, _ := json.Marshal(model.calls[i]); return string(b) }
	if !strings.Contains(sent(0), "mit Loesung") || strings.Contains(sent(0), "nur Aufgaben") || !strings.Contains(sent(1), "Begründen Sie kurz.") {
		t.Error("Klausuren oder Profil fehlen in den Anfragen")
	}
	post("/generate", "", 200, nil)
	if len(model.calls) != 3 {
		t.Fatalf("Klausuren noch einmal gelesen: %d Anfragen", len(model.calls))
	}

	post("/check", `{"question":"fremd","answer":"42"}`, 400, nil)
	post("/check", `{"question":"Rechne","answer":" "}`, 400, nil)
	var res struct {
		Right    bool
		Feedback string
	}
	post("/check", `{"question":"Rechne","answer":"zweiundvierzig"}`, 200, &res)
	if !res.Right || res.Feedback != "Passt." || !strings.Contains(sent(3), "zweiundvierzig") {
		t.Fatalf("Bewertung = %+v", res)
	}
}
