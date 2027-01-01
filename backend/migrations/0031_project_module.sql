-- Art eines Eintrags: PROJECT oder MODULE (Uni-Modul). Module nutzen dieselben Tasks, Notizen und Ressourcen.
ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'PROJECT';
-- Nur für Module: Semester (Freitext, z. B. „WS 26/27“), Credits (ECTS) und Prüfungstermin („YYYY-MM-DD“, NULL = keiner).
ALTER TABLE projects ADD COLUMN semester TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN credits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN exam_date TEXT;
