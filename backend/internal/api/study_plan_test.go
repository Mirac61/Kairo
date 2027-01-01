package api

import (
	"context"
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

func TestStudyPlan(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "CA"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"M01 Start.md", "M02 Pipeline.md"} {
		if err := os.WriteFile(filepath.Join(dir, "CA", f), []byte("x"), 0o644); err != nil {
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
	clock := func() time.Time { return time.Date(2027, 1, 4, 12, 0, 0, 0, time.UTC) }
	projects := service.NewProjectService(repository.NewProjectRepository(db), clock)
	calendar := service.NewCalendarService(repository.NewCalendarRepository(db), time.UTC, clock)
	study := service.NewStudyService(repository.NewStudyRepository(db), store, projects, time.UTC, clock).WithCalendar(calendar)

	exam, folder := "2027-01-20", "CA"
	p, err := projects.Create(ctx, service.CreateProjectInput{Name: "CA", Kind: domain.KindModule, ExamDate: &exam, NotesFolder: folder})
	if err != nil {
		t.Fatal(err)
	}
	other, err := calendar.Create(ctx, service.CreateEventInput{Title: "CA: Klausur", ProjectID: &p.ID, StartAt: "2027-01-20T10:00:00Z", EndAt: "2027-01-20T11:00:00Z"})
	if err != nil {
		t.Fatal(err)
	}
	if err := study.SetWeight(ctx, p.ID, []string{"CA/M01 Start.md", "CA/M02 Pipeline.md"}, 1); err != nil {
		t.Fatal(err)
	}
	daily := "FREQ=DAILY"
	lecture, err := calendar.Create(ctx, service.CreateEventInput{Title: "Vorlesung", RecurrenceRule: &daily, StartAt: "2027-01-01T09:00:00Z", EndAt: "2027-01-01T10:30:00Z"})
	if err != nil {
		t.Fatal(err)
	}
	blocks := func() (out []domain.CalendarEvent) {
		all, err := calendar.List(ctx, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range all {
			if e.ID != other.ID && e.ID != lecture.ID {
				out = append(out, e)
			}
		}
		return out
	}
	in := service.PlanInput{From: "2027-01-04", Start: "10:00", PerDay: 60, LaterFrom: "2027-01-07", LaterStart: "18:00", LaterPerDay: 60}
	for range 2 { // zweimal: der alte Plan wird ersetzt, nicht verdoppelt
		res, err := study.Replan(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		if got := blocks(); len(got) != res.Blocks || got[0].Title != "CA: M01" || got[0].StartAt.Format("02 15:04") != "05 10:30" ||
			got[len(got)-1].StartAt.Format("15:04") != "18:00" {
			t.Fatalf("Plan: %d %+v", res.Blocks, got[0])
		}
	}
	moved, start, end := blocks()[0].ID, "2027-01-05T18:00:00Z", "2027-01-05T19:00:00Z"
	if _, err := calendar.Update(ctx, moved, service.UpdateEventInput{StartAt: &start, EndAt: &end}); err != nil {
		t.Fatal(err)
	}
	_, topics, err := study.Chosen(ctx, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := study.SetContent(ctx, topics[0].ID, domain.StudyContent{Questions: []domain.StudyQuestion{{Question: "q", Correct: "a"}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := study.Finish(ctx, topics[0].ID, 1, 1); err != nil {
		t.Fatal(err)
	}
	e, err := calendar.Get(ctx, moved)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(e.Title, "M01") || !strings.Contains(e.Title, "M02") || e.StartAt.Hour() != 18 {
		t.Fatalf("nach bestandenem Quiz: M02 im verschobenen Block, Zeit bleibt: %+v", e)
	}
	if _, err := calendar.Get(ctx, other.ID); err != nil {
		t.Fatalf("fremder Termin ist weg: %v", err)
	}
}
