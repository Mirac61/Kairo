// Package config liest die Kairo-Konfiguration aus config.json und der Umgebung.
// Umgebungsvariablen haben Vorrang vor der Datei.
package config

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// DefaultHost ist die Standard-Bind-Adresse.
const DefaultHost = "127.0.0.1"

// Config enthält alle Laufzeiteinstellungen.
type Config struct {
	Port      int
	Host      string
	DBPath    string
	TokenPath string
	// ConfigPath ist die Datei mit den Einstellungen aus der WebUI.
	ConfigPath string
	// NotesDir ist der Wurzelordner der Notizen (Markdown-Dateien).
	NotesDir string
	Location *time.Location
	LogLevel slog.Level
	// WorkStart und WorkEnd begrenzen die Arbeitszeit eines Tages in Minuten
	// seit Mitternacht (Ortszeit); immer WorkStart < WorkEnd.
	WorkStart, WorkEnd int
	// AuthEnabled schaltet Login/Session-Cookies ein. Wird automatisch aktiviert,
	// wenn Host nicht 127.0.0.1 ist. KAIRO_AUTH=true erzwingt sie auch bei
	// localhost-Bind, z. B. wenn ein VPN-Port-Forward Anfragen als localhost
	// durchreicht und die Anmeldung trotzdem verlangt werden soll.
	AuthEnabled bool
	// CookieSecure steuert das Secure-Flag des Session-Cookies. Default false,
	// weil Kairo selbst nur HTTP spricht; true nur hinter einem HTTPS-Proxy.
	CookieSecure bool
	// SessionTTL ist die Lebensdauer einer Session.
	SessionTTL time.Duration
	// NtfyURL und NtfyTopic aktivieren Erinnerungen per ntfy (beide gesetzt = an).
	// Der Server erinnert vor Beginn von Aufgaben und Terminen (Vorlauf NtfyLead).
	NtfyURL   string
	NtfyTopic string
	NtfyLead  time.Duration
	// NtfyDigest ist die Uhrzeit (Abstand zu Mitternacht) der täglichen Meldung „heute fällig“; < 0 = aus.
	NtfyDigest time.Duration
	// NtfyWeekly ist die Uhrzeit der Wochenbilanz am Sonntag, NtfyJournal die der abendlichen Journal-Frage; < 0 = aus.
	NtfyWeekly  time.Duration
	NtfyJournal time.Duration
	// AssistantKeyPath ist die Datei mit dem Anthropic-API-Key für Jarvis. Fehlt sie, ist Jarvis aus.
	// Die Datei darf nur für den Besitzer lesbar sein (chmod 600).
	AssistantKeyPath string
	// AssistantModel ist die Claude-Modell-ID, AssistantDailyTokens das Token-Budget pro Tag.
	AssistantModel       string
	AssistantDailyTokens int
	// VoiceKeyPath ist die Datei mit dem ElevenLabs-Key für Sprache in Jarvis (chmod 600). Fehlt sie, gibt es keine Sprache.
	VoiceKeyPath string
	// VoiceID und VoiceModel wählen Stimme und Sprachmodell, VoiceDailyChars deckelt die vorgelesenen Zeichen pro Tag.
	VoiceID         string
	VoiceModel      string
	VoiceDailyChars int
}

// Addr liefert die Listen-Adresse.
func (c Config) Addr() string { return fmt.Sprintf("%s:%d", c.Host, c.Port) }

// RequireAuth sagt, ob Authentifizierung erzwungen werden muss.
func (c Config) RequireAuth() bool { return c.AuthEnabled }

// IsLocalhost sagt, ob Kairo nur an localhost bindet.
func (c Config) IsLocalhost() bool { return c.Host == DefaultHost || c.Host == "localhost" }

// Error beschreibt einen ungültigen Konfigurationswert.
type Error struct {
	Key, Value, Reason string
}

func (e *Error) Error() string {
	return fmt.Sprintf("config: %s=%q ungültig: %s", e.Key, e.Value, e.Reason)
}

// File sind die Einstellungen in config.json, die die WebUI ändern darf.
// Leere Felder bedeuten Standardwert.
type File struct {
	NotesDir  string `json:"notes_dir,omitempty"`
	WorkStart string `json:"work_start,omitempty"`
	WorkEnd   string `json:"work_end,omitempty"`
	Timezone  string `json:"timezone,omitempty"`
	NtfyLead  string `json:"ntfy_lead,omitempty"`
}

// legacyFile sind die Namen bis Oktober 2026; ReadFile liest sie weiter, damit vorhandene Dateien gelten.
type legacyFile struct {
	NotesDir  string `json:"notesDir"`
	WorkStart string `json:"workStart"`
	WorkEnd   string `json:"workEnd"`
}

// FileKeys ordnet jedem Feld von File die Umgebungsvariable zu, die es überschreibt.
var FileKeys = map[string]string{
	"notes_dir": "KAIRO_NOTES_DIR", "work_start": "KAIRO_WORK_START", "work_end": "KAIRO_WORK_END", "timezone": "KAIRO_TIMEZONE",
	"ntfy_lead": "KAIRO_NTFY_LEAD",
}

func (f File) lookup(key string) string {
	return map[string]string{
		"KAIRO_NOTES_DIR": f.NotesDir, "KAIRO_WORK_START": f.WorkStart, "KAIRO_WORK_END": f.WorkEnd, "KAIRO_TIMEZONE": f.Timezone,
		"KAIRO_NTFY_LEAD": f.NtfyLead,
	}[key]
}

// Validate prüft die Werte wie Load und zusätzlich, dass der Notizordner
// existiert und beschreibbar ist.
func (f File) Validate() error {
	if _, err := resolve(f.lookup); err != nil {
		return err
	}
	if f.NotesDir == "" {
		return nil
	}
	if !filepath.IsAbs(f.NotesDir) {
		return &Error{"notes_dir", f.NotesDir, "erwartet absoluten Pfad"}
	}
	probe, err := os.CreateTemp(f.NotesDir, ".kairo-check-*")
	if err != nil {
		return &Error{"notes_dir", f.NotesDir, "Ordner fehlt oder ist nicht beschreibbar"}
	}
	probe.Close()
	return os.Remove(probe.Name())
}

// ReadFile liest config.json; fehlt die Datei, ist das Ergebnis leer.
func ReadFile(path string) (File, error) {
	var f File
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return f, nil
	}
	if err != nil {
		return f, err
	}
	var old legacyFile
	if err := json.Unmarshal(b, &f); err != nil {
		return f, fmt.Errorf("config: %s: %w", path, err)
	}
	_ = json.Unmarshal(b, &old) // gleiche Datei, Fehler kam schon oben
	f.NotesDir = cmp.Or(f.NotesDir, old.NotesDir)
	f.WorkStart = cmp.Or(f.WorkStart, old.WorkStart)
	f.WorkEnd = cmp.Or(f.WorkEnd, old.WorkEnd)
	return f, nil
}

// WriteFile schreibt config.json und legt den Ordner bei Bedarf an.
func WriteFile(path string, f File) error {
	b, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, append(b, '\n'), 0o600)
}

// File liefert die laufenden Werte in der Form von config.json.
// Die Systemzeitzone ist leer.
func (c Config) File() File {
	f := File{NotesDir: c.NotesDir, WorkStart: clock(c.WorkStart), WorkEnd: clock(c.WorkEnd), NtfyLead: c.NtfyLead.String()}
	if c.Location != time.Local {
		f.Timezone = c.Location.String()
	}
	return f
}

func clock(m int) string { return fmt.Sprintf("%02d:%02d", m/60, m%60) }

// Load liest config.json (Pfad aus KAIRO_CONFIG_PATH, sonst
// ~/.config/kairo/config.json) und danach die Umgebung über getenv (z. B. os.Getenv).
func Load(getenv func(string) string) (Config, error) {
	path := getenv("KAIRO_CONFIG_PATH")
	if path == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return Config{}, fmt.Errorf("config: Home-Verzeichnis unbekannt: %w", err)
		}
		path = filepath.Join(home, ".config", "kairo", "config.json")
	}
	f, err := ReadFile(path)
	if err != nil {
		return Config{}, err
	}
	cfg, err := resolve(func(k string) string {
		if v := getenv(k); v != "" {
			return v
		}
		return f.lookup(k)
	})
	cfg.ConfigPath = path
	return cfg, err
}

func resolve(getenv func(string) string) (Config, error) {
	var cfg Config
	var errs []error

	cfg.Host = DefaultHost
	if v := getenv("KAIRO_HOST"); v != "" {
		cfg.Host = v
	}

	cfg.Port = 8742
	if v := getenv("KAIRO_PORT"); v != "" {
		p, err := strconv.Atoi(v)
		if err != nil || p < 1 || p > 65535 {
			errs = append(errs, &Error{"KAIRO_PORT", v, "erwartet Zahl 1-65535"})
		} else {
			cfg.Port = p
		}
	}

	cfg.AuthEnabled = !cfg.IsLocalhost()
	if v := getenv("KAIRO_AUTH"); v != "" {
		enabled, err := strconv.ParseBool(v)
		if err != nil {
			errs = append(errs, &Error{"KAIRO_AUTH", v, "erwartet true|false"})
		} else {
			cfg.AuthEnabled = enabled
		}
	}

	if v := getenv("KAIRO_COOKIE_SECURE"); v != "" {
		secure, err := strconv.ParseBool(v)
		if err != nil {
			errs = append(errs, &Error{"KAIRO_COOKIE_SECURE", v, "erwartet true|false"})
		} else {
			cfg.CookieSecure = secure
		}
	}

	cfg.SessionTTL = 30 * 24 * time.Hour
	if v := getenv("KAIRO_SESSION_TTL"); v != "" {
		ttl, err := time.ParseDuration(v)
		if err != nil || ttl <= 0 {
			errs = append(errs, &Error{"KAIRO_SESSION_TTL", v, "erwartet positive Dauer"})
		} else {
			cfg.SessionTTL = ttl
		}
	}

	cfg.NtfyURL = getenv("KAIRO_NTFY_URL")
	cfg.NtfyTopic = getenv("KAIRO_NTFY_TOPIC")
	cfg.NtfyLead = 10 * time.Minute
	if v := getenv("KAIRO_NTFY_LEAD"); v != "" {
		if d, err := time.ParseDuration(v); err != nil || d < 0 {
			errs = append(errs, &Error{"KAIRO_NTFY_LEAD", v, "erwartet Dauer ≥ 0 (z. B. 10m, 0 = bei Beginn)"})
		} else {
			cfg.NtfyLead = d
		}
	}
	clock := func(name string, def time.Duration) time.Duration {
		v := getenv(name)
		if v == "off" {
			return -1
		}
		if v == "" {
			return def
		}
		t, err := time.Parse("15:04", v)
		if err != nil {
			errs = append(errs, &Error{name, v, "erwartet Uhrzeit HH:MM oder off"})
			return def
		}
		return time.Duration(t.Hour())*time.Hour + time.Duration(t.Minute())*time.Minute
	}
	cfg.NtfyDigest = clock("KAIRO_NTFY_DIGEST", 8*time.Hour)
	cfg.NtfyWeekly = clock("KAIRO_NTFY_WEEKLY", 19*time.Hour)
	cfg.NtfyJournal = clock("KAIRO_NTFY_JOURNAL", 21*time.Hour)

	home, homeErr := os.UserHomeDir()
	cfg.DBPath = getenv("KAIRO_DB_PATH")
	if cfg.DBPath == "" {
		if homeErr != nil {
			errs = append(errs, fmt.Errorf("config: Home-Verzeichnis unbekannt: %w", homeErr))
		}
		cfg.DBPath = filepath.Join(home, ".local", "share", "kairo", "kairo.db")
	}
	cfg.TokenPath = getenv("KAIRO_TOKEN_PATH")
	if cfg.TokenPath == "" {
		cfg.TokenPath = filepath.Join(home, ".config", "kairo", "token")
	}
	cfg.AssistantKeyPath = getenv("KAIRO_ASSISTANT_KEY_FILE")
	if cfg.AssistantKeyPath == "" {
		cfg.AssistantKeyPath = filepath.Join(home, ".config", "kairo", "anthropic_key")
	}
	cfg.AssistantModel = getenv("KAIRO_ASSISTANT_MODEL")
	if cfg.AssistantModel == "" {
		cfg.AssistantModel = "claude-haiku-5-5" // günstigstes Modell; Sonnet per KAIRO_ASSISTANT_MODEL=claude-sonnet-5-5
	}
	cfg.AssistantDailyTokens = 300_000
	if v := getenv("KAIRO_ASSISTANT_DAILY_TOKENS"); v != "" {
		if n, err := strconv.Atoi(v); err != nil || n < 0 {
			errs = append(errs, &Error{"KAIRO_ASSISTANT_DAILY_TOKENS", v, "erwartet Zahl ≥ 0 (0 = Jarvis aus)"})
		} else {
			cfg.AssistantDailyTokens = n
		}
	}
	cfg.VoiceKeyPath = getenv("KAIRO_VOICE_KEY_FILE")
	if cfg.VoiceKeyPath == "" {
		cfg.VoiceKeyPath = filepath.Join(home, ".config", "kairo", "elevenlabs_key")
	}
	cfg.VoiceID = getenv("KAIRO_VOICE_ID")
	if cfg.VoiceID == "" {
		cfg.VoiceID = "JBFqnCBsd6RMkjVDRZzb" // „George“, eine Standardstimme jedes ElevenLabs-Kontos
	} else if !regexp.MustCompile(`^[A-Za-z0-9]{8,40}$`).MatchString(cfg.VoiceID) {
		errs = append(errs, &Error{"KAIRO_VOICE_ID", cfg.VoiceID, "erwartet eine Voice-ID aus ElevenLabs (nur Buchstaben und Ziffern)"})
	}
	cfg.VoiceModel = getenv("KAIRO_VOICE_MODEL")
	if cfg.VoiceModel == "" {
		cfg.VoiceModel = "eleven_v4_turbo"
	}
	cfg.VoiceDailyChars = 30_000
	if v := getenv("KAIRO_VOICE_DAILY_CHARS"); v != "" {
		if n, err := strconv.Atoi(v); err != nil || n < 0 {
			errs = append(errs, &Error{"KAIRO_VOICE_DAILY_CHARS", v, "erwartet Zahl ≥ 0 (0 = Sprache aus)"})
		} else {
			cfg.VoiceDailyChars = n
		}
	}
	cfg.NotesDir = getenv("KAIRO_NOTES_DIR")
	if cfg.NotesDir == "" {
		cfg.NotesDir = filepath.Join(home, "Kairo")
	}

	cfg.Location = time.Local
	if v := getenv("KAIRO_TIMEZONE"); v != "" {
		loc, err := time.LoadLocation(v)
		if err != nil {
			errs = append(errs, &Error{"KAIRO_TIMEZONE", v, "unbekannte IANA-Zeitzone"})
		} else {
			cfg.Location = loc
		}
	}

	cfg.WorkStart, cfg.WorkEnd = 9*60, 17*60
	if v := getenv("KAIRO_WORK_START"); v != "" {
		if m, ok := parseClock(v); ok {
			cfg.WorkStart = m
		} else {
			errs = append(errs, &Error{"KAIRO_WORK_START", v, "erwartet HH:MM"})
		}
	}
	if v := getenv("KAIRO_WORK_END"); v != "" {
		if m, ok := parseClock(v); ok {
			cfg.WorkEnd = m
		} else {
			errs = append(errs, &Error{"KAIRO_WORK_END", v, "erwartet HH:MM"})
		}
	}
	if cfg.WorkStart >= cfg.WorkEnd {
		errs = append(errs, &Error{"KAIRO_WORK_END", getenv("KAIRO_WORK_END"), "muss nach KAIRO_WORK_START liegen"})
	}

	if v := getenv("KAIRO_LOG_LEVEL"); v != "" {
		switch strings.ToLower(v) {
		case "debug":
			cfg.LogLevel = slog.LevelDebug
		case "info":
			cfg.LogLevel = slog.LevelInfo
		case "warn":
			cfg.LogLevel = slog.LevelWarn
		case "error":
			cfg.LogLevel = slog.LevelError
		default:
			errs = append(errs, &Error{"KAIRO_LOG_LEVEL", v, "erwartet debug|info|warn|error"})
		}
	}

	return cfg, errors.Join(errs...)
}

// parseClock liest HH:MM (24 h) als Minuten seit Mitternacht.
func parseClock(v string) (int, bool) {
	t, err := time.Parse("15:04", v)
	if err != nil {
		return 0, false
	}
	return t.Hour()*60 + t.Minute(), true
}
