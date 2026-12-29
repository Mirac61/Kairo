package domain

import (
	"testing"
	"time"
)

func TestStudyTopicAfter(t *testing.T) {
	today := time.Date(2027, 1, 4, 0, 0, 0, 0, time.UTC)
	old := StudyTopic{State: CardState{Due: "2027-01-04", Interval: 10, Ease: 2.5, Reps: 3}}
	if got := old.After(40, today); got.State.Due != "2027-01-05" || got.State.Reps != 0 || got.LastScore != 40 {
		t.Errorf("schlecht: %+v", got)
	}
	if got := old.After(80, today); got.State.Interval != 25 {
		t.Errorf("gut: %+v", got)
	}
}
