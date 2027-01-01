package repository

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"kairo/internal/domain"
)

// AssistantLogRepository speichert das Audit-Log von Jarvis.
type AssistantLogRepository struct{ db *sql.DB }

// NewAssistantLogRepository erzeugt das Repository.
func NewAssistantLogRepository(db *sql.DB) *AssistantLogRepository {
	return &AssistantLogRepository{db: db}
}

// Add hängt einen Eintrag an.
func (r *AssistantLogRepository) Add(ctx context.Context, e domain.AssistantLogEntry) error {
	_, err := r.db.ExecContext(ctx, `INSERT INTO assistant_log (created_at, kind, tool, args, detail, tokens)
		VALUES (?, ?, ?, ?, ?, ?)`, e.CreatedAt.UTC().Format(time.RFC3339Nano), e.Kind, e.Tool, e.Args, e.Detail, e.Tokens)
	if err != nil {
		return fmt.Errorf("repository: Jarvis-Log schreiben: %w", err)
	}
	return nil
}

// TokensSince summiert die Tokens aller Einträge ab since.
func (r *AssistantLogRepository) TokensSince(ctx context.Context, since time.Time) (int, error) {
	var n int
	err := r.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(tokens), 0) FROM assistant_log WHERE created_at >= ?`,
		since.UTC().Format(time.RFC3339Nano)).Scan(&n)
	if err != nil {
		return 0, fmt.Errorf("repository: Jarvis-Tokens lesen: %w", err)
	}
	return n, nil
}

// Prune löscht Einträge vor before.
func (r *AssistantLogRepository) Prune(ctx context.Context, before time.Time) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM assistant_log WHERE created_at < ?`, before.UTC().Format(time.RFC3339Nano))
	if err != nil {
		return fmt.Errorf("repository: Jarvis-Log aufräumen: %w", err)
	}
	return nil
}

// List liefert die neuesten Einträge zuerst.
func (r *AssistantLogRepository) List(ctx context.Context, limit int) ([]domain.AssistantLogEntry, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT id, created_at, kind, tool, args, detail, tokens
		FROM assistant_log ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, fmt.Errorf("repository: Jarvis-Log lesen: %w", err)
	}
	defer rows.Close()
	var out []domain.AssistantLogEntry
	for rows.Next() {
		var e domain.AssistantLogEntry
		var at string
		if err := rows.Scan(&e.ID, &at, &e.Kind, &e.Tool, &e.Args, &e.Detail, &e.Tokens); err != nil {
			return nil, fmt.Errorf("repository: Jarvis-Log lesen: %w", err)
		}
		e.CreatedAt, _ = time.Parse(time.RFC3339Nano, at)
		out = append(out, e)
	}
	return out, rows.Err()
}
