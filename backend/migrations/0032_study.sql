-- Lernen je Modul: Wichtigkeit im Lernplan, Lernart (verstehen oder auswendig) und Ordner im Notizordner mit dem Stoff.
ALTER TABLE projects ADD COLUMN study_priority TEXT NOT NULL DEFAULT 'MEDIUM';
ALTER TABLE projects ADD COLUMN study_mode TEXT NOT NULL DEFAULT 'UNDERSTAND';
ALTER TABLE projects ADD COLUMN notes_folder TEXT NOT NULL DEFAULT '';

-- Ein Thema ist eine Datei (.md oder .pdf) aus dem Ordner. weight: 0 weglassen, 1 normal, 2 wichtig.
-- content: Überblick und Quiz von Jarvis (JSON, leer = noch nicht erstellt). due/interval_days/ease/reps: Lernstand (SM-2) wie bei
-- card_reviews, due leer = noch nie abgefragt. last_score in Prozent, -1 = ohne Quiz abgehakt.
CREATE TABLE study_topics (
    id            TEXT PRIMARY KEY,
    project_id    TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    path          TEXT NOT NULL,
    weight        INTEGER NOT NULL DEFAULT 1,
    content       TEXT NOT NULL DEFAULT '',
    due           TEXT NOT NULL DEFAULT '',
    interval_days INTEGER NOT NULL DEFAULT 0,
    ease          REAL NOT NULL DEFAULT 0,
    reps          INTEGER NOT NULL DEFAULT 0,
    last_score    INTEGER NOT NULL DEFAULT 0,
    learned_on    TEXT NOT NULL DEFAULT '',
    UNIQUE (project_id, path)
);
