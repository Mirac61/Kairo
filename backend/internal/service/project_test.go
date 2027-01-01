package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"kairo/internal/domain"
)

type memStore struct{ m map[string]domain.Project }

func (s *memStore) Create(_ context.Context, p domain.Project) error { s.m[p.ID] = p; return nil }
func (s *memStore) Get(_ context.Context, id string) (domain.Project, error) {
	p, ok := s.m[id]
	if !ok {
		return domain.Project{}, domain.ErrNotFound
	}
	return p, nil
}
func (s *memStore) List(context.Context) ([]domain.Project, error) { return nil, nil }
func (s *memStore) Update(_ context.Context, p domain.Project) error {
	if _, ok := s.m[p.ID]; !ok {
		return domain.ErrNotFound
	}
	s.m[p.ID] = p
	return nil
}
func (s *memStore) Delete(_ context.Context, id string) error { delete(s.m, id); return nil }

func newSvc() (*ProjectService, *time.Time) {
	clock := time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC)
	return NewProjectService(&memStore{m: map[string]domain.Project{}}, func() time.Time { return clock }), &clock
}

func ptr[T any](v T) *T { return &v }

func TestProjectCreateDefaultsAndValidation(t *testing.T) {
	svc, _ := newSvc()
	ctx := context.Background()

	p, err := svc.Create(ctx, CreateProjectInput{Name: "  Beispielprojekt  ", LocalPath: ptr("  ")})
	if err != nil {
		t.Fatal(err)
	}
	if p.Name != "Beispielprojekt" || p.Status != domain.ProjectActive || p.LocalPath != nil || p.ID == "" {
		t.Errorf("Create = %+v", p)
	}

	for name, in := range map[string]CreateProjectInput{
		"leerer Name":     {Name: "   "},
		"falscher Status": {Name: "x", Status: "NOPE"},
	} {
		if _, err := svc.Create(ctx, in); !errors.Is(err, domain.ErrInvalid) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
}

func TestProjectUpdateIsPartial(t *testing.T) {
	svc, clock := newSvc()
	ctx := context.Background()
	p, _ := svc.Create(ctx, CreateProjectInput{Name: "Kairo", Description: "d", LocalPath: ptr(t.TempDir())})

	*clock = clock.Add(time.Hour)
	got, err := svc.Update(ctx, p.ID, UpdateProjectInput{Status: ptr(domain.ProjectPaused)})
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "Kairo" || got.Description != "d" || got.LocalPath == nil || got.Status != domain.ProjectPaused {
		t.Errorf("unveränderte Felder verloren: %+v", got)
	}
	if !got.UpdatedAt.After(got.CreatedAt) {
		t.Error("updated_at nicht fortgeschrieben")
	}

	got, _ = svc.Update(ctx, p.ID, UpdateProjectInput{LocalPath: ptr("")})
	if got.LocalPath != nil {
		t.Error("leerer local_path entfernt Verknüpfung nicht")
	}
	if _, err := svc.Update(ctx, p.ID, UpdateProjectInput{Name: ptr(" ")}); !errors.Is(err, domain.ErrInvalid) {
		t.Errorf("leerer Name: %v", err)
	}
	if _, err := svc.Update(ctx, "missing", UpdateProjectInput{}); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("unbekannte ID: %v", err)
	}
}

// Der Pfad liegt beim Client (Mac), der Server (Pi) prüft nur die Form.
func TestProjectLocalPathFormat(t *testing.T) {
	svc, _ := newSvc()
	ctx := context.Background()
	for _, path := range []string{"proj", "./proj", "~user/proj", "C:proj"} {
		if _, err := svc.Create(ctx, CreateProjectInput{Name: "x", LocalPath: ptr(path)}); !errors.Is(err, domain.ErrInvalid) {
			t.Errorf("%q: err = %v", path, err)
		}
	}
	// Gespeichert wird die Eingabe ohne Leerraum, ~ bleibt ~.
	p, err := svc.Create(ctx, CreateProjectInput{Name: "x", LocalPath: ptr(" ~/gibt-es-hier-nicht ")})
	if err != nil || p.LocalPath == nil || *p.LocalPath != "~/gibt-es-hier-nicht" {
		t.Fatalf("Create mit ~ = %+v, %v", p, err)
	}
	if _, err := svc.Update(ctx, p.ID, UpdateProjectInput{LocalPath: ptr("/Users/test/code/x")}); err != nil {
		t.Errorf("fehlender absoluter Pfad: %v", err)
	}
	if _, err := svc.Update(ctx, p.ID, UpdateProjectInput{LocalPath: ptr("anders")}); !errors.Is(err, domain.ErrInvalid) {
		t.Errorf("relativer Pfad: %v", err)
	}
}

func TestProjectColorValidation(t *testing.T) {
	svc, _ := newSvc()
	ctx := context.Background()
	if _, err := svc.Create(ctx, CreateProjectInput{Name: "x", Color: "pink-ish"}); !errors.Is(err, domain.ErrInvalid) {
		t.Errorf("unbekannte Farbe beim Anlegen: %v", err)
	}
	p, err := svc.Create(ctx, CreateProjectInput{Name: "x", Color: "red"})
	if err != nil || p.Color != "red" {
		t.Fatalf("Create = %+v, %v", p, err)
	}
	if _, err := svc.Update(ctx, p.ID, UpdateProjectInput{Color: ptr("")}); !errors.Is(err, domain.ErrInvalid) {
		t.Errorf("leere Farbe: %v", err)
	}
	if got, err := svc.Update(ctx, p.ID, UpdateProjectInput{Color: ptr("blue")}); err != nil || got.Color != "blue" {
		t.Errorf("Farbe ändern = %+v, %v", got, err)
	}
}

func TestProjectModuleFields(t *testing.T) {
	svc, _ := newSvc()
	ctx := context.Background()

	p, _ := svc.Create(ctx, CreateProjectInput{Name: "Kairo"})
	if p.Kind != domain.KindProject {
		t.Errorf("Standard-Art = %q", p.Kind)
	}

	m, err := svc.Create(ctx, CreateProjectInput{Name: "Computerarchitektur", Kind: domain.KindModule, Semester: " WS 26/27 ", Credits: 6, ExamDate: ptr("2027-02-10")})
	if err != nil {
		t.Fatal(err)
	}
	if m.Kind != domain.KindModule || m.Semester != "WS 26/27" || m.Credits != 6 || m.ExamDate == nil || *m.ExamDate != "2027-02-10" {
		t.Errorf("Modul = %+v", m)
	}

	got, _ := svc.Update(ctx, m.ID, UpdateProjectInput{ExamDate: ptr("")})
	if got.ExamDate != nil || got.Credits != 6 {
		t.Errorf("Prüfungstermin entfernen: %+v", got)
	}

	for name, in := range map[string]CreateProjectInput{
		"falsche Art":      {Name: "x", Kind: "NOPE"},
		"falsches Datum":   {Name: "x", Kind: domain.KindModule, ExamDate: ptr("10.02.2027")},
		"negative Credits": {Name: "x", Kind: domain.KindModule, Credits: -1},
	} {
		if _, err := svc.Create(ctx, in); !errors.Is(err, domain.ErrInvalid) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
}
