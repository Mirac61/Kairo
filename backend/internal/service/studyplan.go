package service

import (
	"context"
	"fmt"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"time"

	"kairo/internal/domain"
)

// Der Lernplan sind gewöhnliche Termine (mit Erinnerung, verschiebbar), erkennbar an external_uid.
const (
	planUID       = "lernplan:"
	planReviewUID = "lernplan:review:"
)

// PlanInput sind die Vorgaben für einen neuen Lernplan.
type PlanInput struct {
	From         string         // ab diesem Tag (YYYY-MM-DD)
	Start        string         // Beginn der Blöcke (HH:MM, Ortszeit)
	PerDay       int            // Minuten am Tag
	TopicMinutes map[string]int // Minuten je Thema nach Modul-ID; fehlt es, gilt 60

	LaterFrom   string // optional: ab diesem Tag gelten LaterStart und LaterPerDay
	LaterStart  string
	LaterPerDay int
}

// PlanResult sagt, was angelegt wurde und was nicht passt.
type PlanResult struct {
	Blocks   int            `json:"blocks"`
	Needed   int            `json:"needed_minutes"`
	Unplaced map[string]int `json:"unplaced"` // Modulname → Themen, die nicht mehr vor die Prüfung passen
	Skipped  int            `json:"skipped"`  // Blöcke, für die neben anderen Terminen kein Platz war
}

// WithCalendar gibt dem Lernplan den Kalender.
func (s *StudyService) WithCalendar(c *CalendarService) *StudyService {
	s.calendar = c
	return s
}

var topicNo = regexp.MustCompile(`^[A-Za-z]{0,2}\d[\d.-]*\b`)

// planModule liest die offenen Themen eines Moduls. labels sind ihre Kurznamen („M03-1“), names die vollen.
func (s *StudyService) planModule(ctx context.Context, p domain.Project) (labels []string, names map[string]string, err error) {
	topics, err := s.store.Topics(ctx, p.ID)
	if err != nil {
		return nil, nil, err
	}
	sortTopics(topics)
	topics = slices.DeleteFunc(topics, func(t domain.StudyTopic) bool { return t.Weight == 0 })
	// Der gemeinsame Anfang aller Dateinamen („algorithmen_skript_“) sagt nichts aus.
	prefix := ""
	if len(topics) > 1 {
		prefix = TopicName(topics[0].Path)
		for _, t := range topics {
			for !strings.HasPrefix(TopicName(t.Path), prefix) {
				prefix = prefix[:len(prefix)-1]
			}
		}
		prefix = prefix[:strings.LastIndexAny(prefix, " _-")+1]
	}
	names = map[string]string{}
	for _, t := range topics {
		if t.MasteredOn != "" {
			continue
		}
		name := strings.ReplaceAll(strings.TrimPrefix(TopicName(t.Path), prefix), "_", " ")
		label := name
		if no := topicNo.FindString(name); no != "" {
			label = no
		}
		if _, taken := names[label]; taken {
			label = name
		}
		labels, names[label] = append(labels, label), name
	}
	return labels, names, nil
}

func planText(p domain.Project, labels []string, names map[string]string) (title, description string) {
	if len(labels) == 0 {
		return p.Name + ": Wiederholen mit Quiz", "Alle Themen bestanden oder verplant: mach ein Quiz auf der Lernseite."
	}
	var full []string
	for _, l := range labels {
		full = append(full, names[l])
	}
	return p.Name + ": " + strings.Join(labels, ", "), strings.Join(full, "\n") + "\n\nDanach das Quiz auf der Lernseite machen."
}

// future liefert die künftigen Lernblöcke, nach Beginn sortiert.
func (s *StudyService) future(ctx context.Context) ([]domain.CalendarEvent, error) {
	all, err := s.calendar.List(ctx, nil, nil)
	if err != nil {
		return nil, err
	}
	now := s.now()
	all = slices.DeleteFunc(all, func(e domain.CalendarEvent) bool {
		return e.ExternalUID == nil || !strings.HasPrefix(*e.ExternalUID, planUID) || !e.StartAt.After(now)
	})
	slices.SortFunc(all, func(a, b domain.CalendarEvent) int { return a.StartAt.Compare(b.StartAt) })
	return all, nil
}

// Replan ersetzt alle künftigen Lernblöcke durch einen neuen Plan ab in.From. Vergangene bleiben stehen.
func (s *StudyService) Replan(ctx context.Context, in PlanInput) (PlanResult, error) {
	res := PlanResult{Unplaced: map[string]int{}}
	from, err := time.Parse(time.DateOnly, in.From)
	if err != nil {
		return res, fmt.Errorf("%w: from muss YYYY-MM-DD sein", domain.ErrInvalid)
	}
	first, err := dayTime(in.Start, in.PerDay)
	if err != nil {
		return res, err
	}
	later, laterFrom := first, time.Time{}
	if in.LaterFrom != "" {
		if laterFrom, err = time.Parse(time.DateOnly, in.LaterFrom); err != nil {
			return res, fmt.Errorf("%w: later_from muss YYYY-MM-DD sein", domain.ErrInvalid)
		}
		if later, err = dayTime(in.LaterStart, in.LaterPerDay); err != nil {
			return res, err
		}
	}
	pace := func(day time.Time) planPace {
		if !laterFrom.IsZero() && !day.Before(laterFrom) {
			return later
		}
		return first
	}
	at := func(day time.Time) time.Time {
		c := pace(day).start
		return time.Date(day.Year(), day.Month(), day.Day(), c.Hour(), c.Minute(), 0, 0, s.loc)
	}
	if from.Before(s.today()) {
		from = s.today()
	}
	if !at(from).After(s.now()) {
		from = from.AddDate(0, 0, 1)
	}
	ps, err := s.projects.List(ctx)
	if err != nil {
		return res, err
	}
	var mods []domain.PlanModule
	var projects []domain.Project
	var names []map[string]string
	for _, p := range ps {
		exam, ok := s.exam(p)
		if !ok || p.Kind != domain.KindModule || p.Status != domain.ProjectActive {
			continue
		}
		labels, full, err := s.planModule(ctx, p)
		if err != nil {
			return res, err
		}
		if len(full) == 0 {
			if all, err := s.store.Topics(ctx, p.ID); err != nil || len(all) == 0 {
				continue // ohne Themen gibt es auch nichts zu wiederholen
			}
		}
		minutes := in.TopicMinutes[p.ID]
		if minutes == 0 {
			minutes = 60
		}
		if minutes < 15 || minutes > 600 {
			return res, fmt.Errorf("%w: 15 bis 600 Minuten je Thema", domain.ErrInvalid)
		}
		mods = append(mods, domain.PlanModule{Name: p.Name, Exam: exam, Open: labels, TopicMinutes: minutes})
		projects, names = append(projects, p), append(names, full)
	}
	plan := domain.PlanStudy(from, func(day time.Time) int { return pace(day).minutes }, mods)
	if len(plan.Blocks) == 0 {
		return res, fmt.Errorf("%w: nichts zu planen (Module brauchen Themen und ein künftiges Prüfungsdatum)", domain.ErrInvalid)
	}
	old, err := s.future(ctx)
	if err != nil {
		return res, err
	}
	busy, err := s.busy(ctx, at(from))
	if err != nil {
		return res, err
	}
	// Erst anlegen, dann löschen: Bricht es ab, stehen Blöcke doppelt da, aber keiner fehlt.
	var day time.Time
	var start time.Time
	for _, b := range plan.Blocks {
		if b.Day != day {
			day, start = b.Day, at(b.Day)
		}
		length := time.Duration(b.Minutes) * time.Minute
		start = freeSlot(start, length, busy)
		end := start.Add(length)
		if end.In(s.loc).Day() != b.Day.Day() {
			res.Skipped++
			continue
		}
		p := projects[b.Module]
		title, description := planText(p, b.Topics, names[b.Module])
		uid := planUID + domain.NewID()
		if b.Topics == nil {
			uid = planReviewUID + domain.NewID()
		}
		if _, err := s.calendar.create(ctx, CreateEventInput{Title: title, Description: description, ProjectID: &p.ID,
			StartAt: start.Format(time.RFC3339), EndAt: end.Format(time.RFC3339)}, &uid); err != nil {
			return res, err
		}
		start = end
	}
	for _, e := range old {
		if err := s.calendar.Delete(ctx, e.ID); err != nil {
			return res, err
		}
	}
	res.Blocks, res.Needed = len(plan.Blocks)-res.Skipped, plan.Needed
	for i, n := range plan.Unplaced {
		if n > 0 {
			res.Unplaced[mods[i].Name] = n
		}
	}
	return res, nil
}

type planPace struct {
	start   time.Time // nur die Uhrzeit zählt
	minutes int
}

func dayTime(start string, minutes int) (planPace, error) {
	clock, err := time.Parse("15:04", start)
	if err != nil || minutes < 30 || minutes > 720 {
		return planPace{}, fmt.Errorf("%w: Beginn (HH:MM) und 30 bis 720 Minuten am Tag nötig", domain.ErrInvalid)
	}
	return planPace{clock, minutes}, nil
}

// busy sind die Termine ab from, die nicht zum Lernplan gehören (auch Serien), nach Beginn sortiert.
func (s *StudyService) busy(ctx context.Context, from time.Time) ([]domain.EventInstance, error) {
	all, err := s.calendar.Occurrences(ctx, from, from.AddDate(1, 0, 0))
	if err != nil {
		return nil, err
	}
	all = slices.DeleteFunc(all, func(e domain.EventInstance) bool {
		return e.Event.ExternalUID != nil && strings.HasPrefix(*e.Event.ExternalUID, planUID)
	})
	slices.SortFunc(all, func(a, b domain.EventInstance) int { return a.Start.Compare(b.Start) })
	return all, nil
}

// freeSlot schiebt start hinter jeden Termin, der sich mit dem Block überschneiden würde.
func freeSlot(start time.Time, length time.Duration, busy []domain.EventInstance) time.Time {
	for _, e := range busy {
		if e.Start.Before(start.Add(length)) && e.End.After(start) {
			start = e.End
		}
	}
	return start
}

// refill verteilt die noch offenen Themen auf die künftigen Lernblöcke eines Moduls. Zeiten bleiben, wie sie sind,
// auch von Hand verschobene. Ein Fehler wird nur geloggt: Das Quiz-Ergebnis ist schon gespeichert.
func (s *StudyService) refill(ctx context.Context, p domain.Project) {
	if s.calendar == nil {
		return
	}
	err := func() error {
		all, err := s.future(ctx)
		if err != nil {
			return err
		}
		var blocks []domain.CalendarEvent
		var minutes []int
		for _, e := range all {
			if e.ProjectID != nil && *e.ProjectID == p.ID && !strings.HasPrefix(*e.ExternalUID, planReviewUID) {
				blocks = append(blocks, e)
				minutes = append(minutes, int(e.EndAt.Sub(e.StartAt).Minutes()))
			}
		}
		if len(blocks) == 0 {
			return nil
		}
		labels, names, err := s.planModule(ctx, p)
		if err != nil {
			return err
		}
		for i, topics := range domain.SpreadTopics(minutes, labels) {
			title, description := planText(p, topics, names)
			if title == blocks[i].Title {
				continue
			}
			if _, err := s.calendar.Update(ctx, blocks[i].ID, UpdateEventInput{Title: &title, Description: &description}); err != nil {
				return err
			}
		}
		return nil
	}()
	if err != nil {
		slog.Warn("Lernplan nachziehen", "modul", p.Name, "err", err)
	}
}
