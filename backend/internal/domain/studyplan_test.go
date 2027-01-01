package domain

import (
	"reflect"
	"testing"
	"time"
)

func TestPlanStudy(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2027, 1, d, 0, 0, 0, 0, time.UTC) }
	ms := []PlanModule{
		{Name: "A", Exam: day(11), Open: []string{"a1", "a2", "a3"}, TopicMinutes: 60},
		{Name: "B", Exam: day(5), Open: []string{"b1", "b2"}, TopicMinutes: 90},
	}
	perDayOf := func(n int) func(time.Time) int { return func(time.Time) int { return n } }
	p := PlanStudy(day(1), perDayOf(120), ms)
	perDay := map[time.Time]int{}
	seen := map[string]bool{}
	for _, b := range p.Blocks {
		if !b.Day.Before(ms[b.Module].Exam) {
			t.Fatalf("Block am oder nach der Prüfung: %+v", b)
		}
		perDay[b.Day] += b.Minutes
		for _, x := range b.Topics {
			seen[x] = true
		}
	}
	for d, m := range perDay {
		if m > 120 {
			t.Fatalf("%s: %d Minuten", d, m)
		}
	}
	if len(seen) != 5 || p.Unplaced[0]+p.Unplaced[1] != 0 {
		t.Fatalf("nicht alles verplant: %v %v", seen, p.Unplaced)
	}
	if last := p.Blocks[len(p.Blocks)-1]; last.Day != day(10) || last.Topics != nil {
		t.Fatalf("vor der letzten Prüfung wird wiederholt: %+v", last)
	}
	tight := PlanStudy(day(4), perDayOf(60), ms)
	if tight.Unplaced[1] != 2 || tight.Needed != 180 {
		t.Fatalf("Überlast nicht gemeldet: %+v", tight)
	}
}

func TestSpreadTopics(t *testing.T) {
	got := SpreadTopics([]int{60, 60, 60}, []string{"a", "b"})
	if want := [][]string{{"a"}, {"a", "b"}, {"b"}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	if got := SpreadTopics([]int{120}, []string{"a", "b", "c"}); len(got[0]) != 3 {
		t.Fatalf("alle offenen Themen in den einen Block: %v", got)
	}
}
