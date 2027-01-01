-- Skill-Tree: welche Themen zuerst sitzen sollten, und wann ein Thema zum ersten Mal gemeistert wurde.
-- mastered_on wird nur einmal gesetzt: Ein schlechter Tag bei einer Wiederholung nimmt nichts zurück.
ALTER TABLE study_topics ADD COLUMN mastered_on TEXT NOT NULL DEFAULT '';
UPDATE study_topics SET mastered_on = learned_on WHERE learned_on <> '' AND last_score >= 60;

CREATE TABLE study_prereqs (
    topic_id    TEXT NOT NULL REFERENCES study_topics (id) ON DELETE CASCADE,
    requires_id TEXT NOT NULL REFERENCES study_topics (id) ON DELETE CASCADE,
    PRIMARY KEY (topic_id, requires_id)
);
