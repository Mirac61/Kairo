package domain

import "time"

// StudyMode ist die Lernart eines Moduls; sie bestimmt, welche Fragen Jarvis stellt.
type StudyMode string

const (
	StudyUnderstand StudyMode = "UNDERSTAND"
	StudyMemorize   StudyMode = "MEMORIZE"
)

// Valid meldet, ob m eine bekannte Lernart ist.
func (m StudyMode) Valid() bool { return m == StudyUnderstand || m == StudyMemorize }

// StudyQuestion ist eine Quizfrage mit einer richtigen und drei falschen Antworten. Ohne falsche Antworten ist es
// eine Aufgabe: Die Lösung wird eingetippt, Correct ist die Musterlösung.
type StudyQuestion struct {
	Question    string   `json:"question"`
	Correct     string   `json:"correct"`
	Wrong       []string `json:"wrong"`
	Explanation string   `json:"explanation"`
	Page        int      `json:"page,omitempty"` // Bildfrage: auf dieser PDF-Seite deckt die App Correct ab
}

// StudyContent ist, was Jarvis aus einer Datei macht. Markdown mit Formeln in $…$.
type StudyContent struct {
	Summary   string          `json:"summary"`  // ein Satz für die Themenliste
	Overview  string          `json:"overview"` // das große Ganze zum Lesen vor dem Quiz
	Questions []StudyQuestion `json:"questions"`
	ExamStyle bool            `json:"exam_style,omitempty"` // Aufgaben nach dem Vorbild der Altklausuren
}

// MasterPercent ist die Bestehensgrenze eines Quiz: ab hier gilt das Thema als gemeistert.
const MasterPercent = 60

// StudyTopic ist eine Datei als Lernthema mit Lernstand.
type StudyTopic struct {
	ID        string
	ProjectID string
	Path      string // im Notizordner
	Weight    int    // 0 weglassen, 1 lernen
	Content   *StudyContent
	State     CardState // Due leer: noch nie abgefragt
	LastScore int       // Prozent
	LearnedOn string    // Tag des letzten Quiz
	Missing   bool      // Datei liegt nicht (mehr) im Ordner des Moduls; nicht gespeichert

	Requires   []string // IDs der Themen, die zuerst sitzen sollten
	MasteredOn string   // Tag des ersten bestandenen Quiz, leer = noch nie
}

// Master merkt sich das erste bestandene Quiz.
func (t StudyTopic) Master(score int, today time.Time) StudyTopic {
	if t.MasteredOn == "" && score >= MasterPercent {
		t.MasteredOn = today.Format(time.DateOnly)
	}
	return t
}

// After berechnet den Lernstand nach einem Quiz mit score Prozent. Unter 60 % kommt das Thema morgen
// wieder, ab 90 % erst später.
func (t StudyTopic) After(score int, today time.Time) StudyTopic {
	switch {
	case score < MasterPercent:
		t.State = t.State.Next(GradeAgain, today)
		t.State.Interval = 1
		t.State.Due = today.AddDate(0, 0, 1).Format(time.DateOnly)
	case score < 90:
		t.State = t.State.Next(GradeGood, today)
	default:
		t.State = t.State.Next(GradeEasy, today)
	}
	t.LastScore, t.LearnedOn = score, today.Format(time.DateOnly)
	return t.Master(score, today)
}

// HasCycle meldet, ob die Voraussetzungen (Thema → was es braucht) im Kreis laufen.
func HasCycle(requires map[string][]string) bool {
	state := map[string]int{} // 1 auf dem Weg, 2 fertig
	var walk func(string) bool
	walk = func(id string) bool {
		if state[id] != 0 {
			return state[id] == 1
		}
		state[id] = 1
		for _, r := range requires[id] {
			if walk(r) {
				return true
			}
		}
		state[id] = 2
		return false
	}
	for id := range requires {
		if walk(id) {
			return true
		}
	}
	return false
}

// LearnDays ist die Zahl der Tage für neuen Stoff, wenn left Tage bis zur Prüfung bleiben; der Rest gehört der Wiederholung.
func LearnDays(left int) int { return max(1, left-min(7, left/4)) }
