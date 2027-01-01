package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"kairo/internal/domain"
)

// StudyRepository speichert die Lernthemen der Module.
type StudyRepository struct{ db *sql.DB }

// NewStudyRepository erzeugt ein StudyRepository.
func NewStudyRepository(db *sql.DB) *StudyRepository { return &StudyRepository{db: db} }

const studyColumns = `id, project_id, path, weight, content, due, interval_days, ease, reps, last_score, learned_on, mastered_on`

func scanTopic(s scanner) (domain.StudyTopic, error) {
	var t domain.StudyTopic
	var content string
	if err := s.Scan(&t.ID, &t.ProjectID, &t.Path, &t.Weight, &content, &t.State.Due, &t.State.Interval, &t.State.Ease,
		&t.State.Reps, &t.LastScore, &t.LearnedOn, &t.MasteredOn); err != nil {
		return t, err
	}
	if content != "" {
		if err := json.Unmarshal([]byte(content), &t.Content); err != nil {
			return t, fmt.Errorf("content: %w", err)
		}
	}
	return t, nil
}

// Topics liefert alle Themen eines Moduls (projectID leer: aller Module).
func (r *StudyRepository) Topics(ctx context.Context, projectID string) ([]domain.StudyTopic, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+studyColumns+` FROM study_topics WHERE ? = '' OR project_id = ? ORDER BY path`, projectID, projectID)
	if err != nil {
		return nil, fmt.Errorf("repository: Lernthemen lesen: %w", err)
	}
	defer rows.Close()
	var out []domain.StudyTopic
	for rows.Next() {
		t, err := scanTopic(rows)
		if err != nil {
			return nil, fmt.Errorf("repository: Lernthema lesen: %w", err)
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, r.addRequires(ctx, out)
}

// addRequires füllt die Voraussetzungen der Themen.
func (r *StudyRepository) addRequires(ctx context.Context, topics []domain.StudyTopic) error {
	at := map[string]int{}
	for i, t := range topics {
		at[t.ID] = i
	}
	rows, err := r.db.QueryContext(ctx, `SELECT topic_id, requires_id FROM study_prereqs ORDER BY requires_id`)
	if err != nil {
		return fmt.Errorf("repository: Voraussetzungen lesen: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, req string
		if err := rows.Scan(&id, &req); err != nil {
			return fmt.Errorf("repository: Voraussetzung lesen: %w", err)
		}
		if i, ok := at[id]; ok {
			topics[i].Requires = append(topics[i].Requires, req)
		}
	}
	return rows.Err()
}

// SetRequires ersetzt die Voraussetzungen der genannten Themen, alle oder keine.
func (r *StudyRepository) SetRequires(ctx context.Context, requires map[string][]string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("repository: Voraussetzungen speichern: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	for id, reqs := range requires {
		if _, err := tx.ExecContext(ctx, `DELETE FROM study_prereqs WHERE topic_id = ?`, id); err != nil {
			return fmt.Errorf("repository: Voraussetzungen speichern: %w", err)
		}
		for _, req := range reqs {
			if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO study_prereqs (topic_id, requires_id) VALUES (?, ?)`, id, req); err != nil {
				return fmt.Errorf("repository: Voraussetzungen speichern: %w", mapFK(err))
			}
		}
	}
	return tx.Commit()
}

// Topic liefert ein Thema oder domain.ErrNotFound.
func (r *StudyRepository) Topic(ctx context.Context, id string) (domain.StudyTopic, error) {
	t, err := scanTopic(r.db.QueryRowContext(ctx, `SELECT `+studyColumns+` FROM study_topics WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return t, domain.ErrNotFound
	}
	if err != nil {
		return t, fmt.Errorf("repository: Lernthema lesen: %w", err)
	}
	one := []domain.StudyTopic{t}
	if err := r.addRequires(ctx, one); err != nil {
		return t, err
	}
	return one[0], nil
}

// SetWeight nimmt eine Datei als Thema auf oder ändert ihr Gewicht; Lernstand und Inhalt bleiben.
func (r *StudyRepository) SetWeight(ctx context.Context, projectID, path string, weight int) error {
	_, err := r.db.ExecContext(ctx, `INSERT INTO study_topics (id, project_id, path, weight) VALUES (?, ?, ?, ?)
		ON CONFLICT (project_id, path) DO UPDATE SET weight = excluded.weight`, domain.NewID(), projectID, path, weight)
	if err != nil {
		return fmt.Errorf("repository: Lernthema speichern: %w", mapFK(err))
	}
	return nil
}

// SetContent speichert Überblick und Quiz.
func (r *StudyRepository) SetContent(ctx context.Context, id string, c domain.StudyContent) error {
	b, err := json.Marshal(c)
	if err != nil {
		return err
	}
	return r.exec(ctx, `UPDATE study_topics SET content = ? WHERE id = ?`, string(b), id)
}

// SaveState speichert den Lernstand nach einem Quiz.
func (r *StudyRepository) SaveState(ctx context.Context, t domain.StudyTopic) error {
	return r.exec(ctx, `UPDATE study_topics SET due = ?, interval_days = ?, ease = ?, reps = ?, last_score = ?, learned_on = ?, mastered_on = ? WHERE id = ?`,
		t.State.Due, t.State.Interval, t.State.Ease, t.State.Reps, t.LastScore, t.LearnedOn, t.MasteredOn, t.ID)
}

// ExamStyle liefert, was aus den Altklausuren eines Moduls gemerkt ist; leer, wenn noch nichts.
func (r *StudyRepository) ExamStyle(ctx context.Context, projectID string) (files, style string, err error) {
	err = r.db.QueryRowContext(ctx, `SELECT files, style FROM study_exams WHERE project_id = ?`, projectID).Scan(&files, &style)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", nil
	}
	if err != nil {
		return "", "", fmt.Errorf("repository: Klausurstil lesen: %w", err)
	}
	return files, style, nil
}

// SetExamStyle merkt sich den Klausurstil eines Moduls.
func (r *StudyRepository) SetExamStyle(ctx context.Context, projectID, files, style string) error {
	_, err := r.db.ExecContext(ctx, `INSERT INTO study_exams (project_id, files, style) VALUES (?, ?, ?)
		ON CONFLICT (project_id) DO UPDATE SET files = excluded.files, style = excluded.style`, projectID, files, style)
	if err != nil {
		return fmt.Errorf("repository: Klausurstil speichern: %w", mapFK(err))
	}
	return nil
}

func (r *StudyRepository) exec(ctx context.Context, query string, args ...any) error {
	res, err := r.db.ExecContext(ctx, query, args...)
	if err != nil {
		return fmt.Errorf("repository: Lernthema speichern: %w", err)
	}
	return requireAffected(res)
}
