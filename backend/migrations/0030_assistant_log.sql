-- Audit-Log von Jarvis: jede Modellanfrage (kind=chat, mit Tokens) und jeder Tool-Aufruf
-- (read/propose/confirm/reject/fail). Dient auch als Grundlage für das Tages-Token-Budget.
CREATE TABLE assistant_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT    NOT NULL,
    kind       TEXT    NOT NULL,
    tool       TEXT    NOT NULL DEFAULT '',
    args       TEXT    NOT NULL DEFAULT '',
    detail     TEXT    NOT NULL DEFAULT '',
    tokens     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX assistant_log_created_at ON assistant_log (created_at);
