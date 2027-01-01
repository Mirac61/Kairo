package domain

import (
	"testing"
	"time"
)

func TestHasCycle(t *testing.T) {
	if HasCycle(map[string][]string{"b": {"a"}, "c": {"a", "b"}}) {
		t.Error("Raute ist kein Kreis")
	}
	if !HasCycle(map[string][]string{"a": {"c"}, "b": {"a"}, "c": {"b"}}) {
		t.Error("a-b-c ist ein Kreis")
	}
}

func TestMastery(t *testing.T) {
	day := time.Date(2027, 1, 4, 0, 0, 0, 0, time.UTC)
	topic := StudyTopic{}.After(59, day)
	if topic.MasteredOn != "" {
		t.Error("59 % besteht nicht")
	}
	topic = topic.After(60, day.AddDate(0, 0, 1)).After(10, day.AddDate(0, 0, 2))
	if topic.MasteredOn != "2027-01-05" {
		t.Errorf("einmal gemeistert bleibt: %q", topic.MasteredOn)
	}
}
