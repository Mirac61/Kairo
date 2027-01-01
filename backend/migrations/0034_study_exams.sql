-- Was Jarvis aus den Altklausuren eines Moduls gelernt hat (Stil, typische Aufgaben je Thema), damit er sie nicht für
-- jedes Quiz neu liest. files: Pfad und Größe der gelesenen Dateien; ändern sie sich, liest er neu.
CREATE TABLE study_exams (
    project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    files      TEXT NOT NULL,
    style      TEXT NOT NULL
);
