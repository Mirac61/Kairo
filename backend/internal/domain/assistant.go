package domain

import "time"

// AssistantLogEntry ist ein Eintrag im Audit-Log von Jarvis.
// Kind: chat (Modellanfrage), read, propose, confirm, reject oder fail.
type AssistantLogEntry struct {
	ID        int64
	CreatedAt time.Time
	Kind      string
	Tool      string
	Args      string
	Detail    string
	Tokens    int
}
