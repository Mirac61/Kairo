package domain

import (
	"math"
	"slices"
	"time"
)

const (
	planMinChunk      = 30 // kürzere Reste eines Tages bleiben frei
	planReviewMinutes = 60
)

// PlanModule ist ein Modul für den Lernplan. Exam und alle Tage sind Kalendertage (Mitternacht UTC).
type PlanModule struct {
	Name         string
	Exam         time.Time
	Open         []string // noch nicht bestandene Themen in Lernreihenfolge
	TopicMinutes int
}

// PlanBlock ist ein Lernblock an einem Tag. Module zeigt in die übergebene Liste.
type PlanBlock struct {
	Module  int
	Day     time.Time
	Minutes int
	Topics  []string // leer = Wiederholen mit Quiz
}

// Plan ist das Ergebnis von PlanStudy.
type Plan struct {
	Blocks   []PlanBlock
	Needed   int   // Minuten am Tag, die für alles bis zu den Prüfungen nötig wären
	Unplaced []int // je Modul: Themen, die nicht mehr vor die Prüfung passen
}

func daysBetween(from, to time.Time) int { return int(to.Sub(from).Hours() / 24) }

// PlanStudy verteilt die offenen Themen ab from auf die Tage vor den Prüfungen, höchstens perDay(Tag) Minuten am Tag.
// Dran ist jeweils das Modul mit dem meisten Rest je verbleibendem Lerntag; Tage ohne neuen Stoff werden Wiederholung.
func PlanStudy(from time.Time, perDay func(time.Time) int, ms []PlanModule) Plan {
	rest := make([]int, len(ms))    // offene Minuten
	next := make([]int, len(ms))    // erstes offenes Thema
	used := make([]int, len(ms))    // schon verplante Minuten dieses Themas
	reviews := make([]int, len(ms)) // verteilt die Wiederholungen reihum
	var last time.Time
	for i, m := range ms {
		rest[i] = len(m.Open) * m.TopicMinutes
		if m.Exam.After(last) {
			last = m.Exam
		}
	}
	p := Plan{Needed: neededPerDay(from, ms), Unplaced: make([]int, len(ms))}
	for day := from; day.Before(last); day = day.AddDate(0, 0, 1) {
		budget := perDay(day)
		free, start := budget, len(p.Blocks)
		for free > 0 {
			best, score := -1, 0.0
			for i, m := range ms {
				if rest[i] == 0 || !day.Before(m.Exam) {
					continue
				}
				learnEnd := from.AddDate(0, 0, LearnDays(daysBetween(from, m.Exam)))
				if s := float64(rest[i]) / float64(max(1, daysBetween(day, learnEnd))); s > score {
					best, score = i, s
				}
			}
			if best < 0 {
				break
			}
			m := ms[best]
			left := m.TopicMinutes - used[best]
			if free < planMinChunk && left > free {
				break
			}
			take := min(free, left)
			topic := m.Open[next[best]]
			free, rest[best], used[best] = free-take, rest[best]-take, used[best]+take
			if used[best] == m.TopicMinutes {
				next[best], used[best] = next[best]+1, 0
			}
			k := slices.IndexFunc(p.Blocks[start:], func(b PlanBlock) bool { return b.Module == best })
			if k < 0 {
				p.Blocks = append(p.Blocks, PlanBlock{Module: best, Day: day, Minutes: take, Topics: []string{topic}})
				continue
			}
			b := &p.Blocks[start+k]
			b.Minutes += take
			if b.Topics[len(b.Topics)-1] != topic {
				b.Topics = append(b.Topics, topic)
			}
		}
		if len(p.Blocks) > start {
			continue
		}
		best := -1
		for i, m := range ms {
			if rest[i] == 0 && day.Before(m.Exam) && (best < 0 || reviews[i] < reviews[best] || reviews[i] == reviews[best] && m.Exam.Before(ms[best].Exam)) {
				best = i
			}
		}
		if best >= 0 {
			reviews[best]++
			p.Blocks = append(p.Blocks, PlanBlock{Module: best, Day: day, Minutes: min(planReviewMinutes, budget)})
		}
	}
	for i, m := range ms {
		if rest[i] > 0 {
			p.Unplaced[i] = len(m.Open) - next[i]
		}
	}
	return p
}

// neededPerDay ist das Tagespensum, mit dem jede Prüfung noch erreichbar ist, auf Viertelstunden aufgerundet.
func neededPerDay(from time.Time, ms []PlanModule) int {
	byExam := slices.Clone(ms)
	slices.SortFunc(byExam, func(a, b PlanModule) int { return a.Exam.Compare(b.Exam) })
	sum, need := 0, 0.0
	for _, m := range byExam {
		sum += len(m.Open) * m.TopicMinutes
		if d := daysBetween(from, m.Exam); d > 0 {
			need = max(need, float64(sum)/float64(LearnDays(d)))
		}
	}
	return int(math.Ceil(need/15)) * 15
}

// SpreadTopics verteilt open gleichmäßig nach Dauer auf Blöcke: je Block die Themen, deren Anteil er berührt.
func SpreadTopics(minutes []int, open []string) [][]string {
	total := 0
	for _, m := range minutes {
		total += m
	}
	out := make([][]string, len(minutes))
	n, at := len(open), 0
	for k, m := range minutes {
		for i := range open {
			if i*total < (at+m)*n && (i+1)*total > at*n {
				out[k] = append(out[k], open[i])
			}
		}
		at += m
	}
	return out
}
