package domain

import (
	"slices"
	"time"
)

// ProjectStatus ist der Lebenszyklus eines Projekts.
type ProjectStatus string

const (
	ProjectActive    ProjectStatus = "ACTIVE"
	ProjectPaused    ProjectStatus = "PAUSED"
	ProjectCompleted ProjectStatus = "COMPLETED"
	ProjectArchived  ProjectStatus = "ARCHIVED"
)

// Valid meldet, ob s ein bekannter Status ist.
func (s ProjectStatus) Valid() bool {
	switch s {
	case ProjectActive, ProjectPaused, ProjectCompleted, ProjectArchived:
		return true
	}
	return false
}

// ProjectColors ist die Palette für Projektfarben (Namen der Akzentfarben der WebUI), in der
// Reihenfolge, in der neue Projekte sie bekommen.
var ProjectColors = []string{"violet", "blue", "orange", "aqua", "pink", "yellow", "green", "red"}

// ValidProjectColor meldet, ob c in der Palette steht.
func ValidProjectColor(c string) bool { return slices.Contains(ProjectColors, c) }

// ProjectKind unterscheidet echte Projekte von Uni-Modulen.
type ProjectKind string

const (
	KindProject ProjectKind = "PROJECT"
	KindModule  ProjectKind = "MODULE"
)

// Valid meldet, ob k eine bekannte Art ist.
func (k ProjectKind) Valid() bool { return k == KindProject || k == KindModule }

// Project bündelt Tasks und Ressourcen und kann mit einem lokalen Ordner
// (VSCodium-Workspace) verbunden sein.
type Project struct {
	ID          string
	Name        string
	Description string
	LocalPath   *string
	GitHubRepo  *string // „owner/name“
	Status      ProjectStatus
	Color       string // aus ProjectColors
	Icon        string // Name aus dem Frontend-Icon-Satz oder leer
	Kind        ProjectKind
	Semester    string  // nur Module, Freitext
	Credits     int     // nur Module, ECTS
	ExamDate    *string // nur Module, „YYYY-MM-DD“
	// Nur Module, für den Lernplan:
	StudyPriority TaskPriority // LOW, MEDIUM oder HIGH
	StudyMode     StudyMode
	NotesFolder   string // Ordner im Notizordner mit dem Stoff, leer = keiner
	CreatedAt     time.Time
	UpdatedAt     time.Time
}
