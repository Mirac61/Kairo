package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Sprache für Jarvis über ElevenLabs: Aufnahme → Text (Scribe) und Antwort → Audio.
// Der API-Key bleibt auf dem Server; der Browser spricht nur mit Kairo.

const (
	voiceMaxAudioBytes = 10 << 20 // reicht für einige Minuten Opus/AAC
	voiceMaxSpeakRunes = 3000
	voicePerMinute     = 20
	voiceTimeout       = 60 * time.Second
	// shortcut: fester Deckel für Spracherkennungen pro Tag (Aufnahmen ≤ 2 min, also ≤ 10 h Audio); bei Bedarf konfigurierbar machen
	voiceMaxTranscribesPerDay = 300
)

var (
	errVoiceBudget = errors.New("Die Sprachausgabe hat ihr Tagesbudget aufgebraucht. Ab Mitternacht geht es weiter.")
	errVoiceHeard  = errors.New("Die Spracherkennung hat ihr Tagesbudget aufgebraucht. Ab Mitternacht geht es weiter.")
	errVoiceRate   = errors.New("Zu viele Sprachanfragen in kurzer Zeit. Versuch es in einer Minute noch einmal.")
	langCode       = regexp.MustCompile(`^[a-z]{2}$`)
)

// Voice spricht mit ElevenLabs. Key, VoiceID, STTModel und TTSModel sind Pflicht.
type Voice struct {
	Key, VoiceID, STTModel, TTSModel string
	// DailyChars deckelt die vorgelesenen Zeichen pro Tag (das kostet bei ElevenLabs Geld).
	DailyChars int
	BaseURL    string // leer = https://api.elevenlabs.io (Tests setzen einen Fake)
	Client     *http.Client
	Now        func() time.Time
	// Location bestimmt, wann das Tagesbudget zurückgesetzt wird; nil = Zeitzone des Prozesses.
	Location *time.Location

	mu    sync.Mutex
	day   string
	used  int // shortcut: Zähler nur im Speicher, ein Neustart setzt ihn zurück; bei Bedarf ins Assistant-Log
	heard int // Spracherkennungen heute, ebenso nur im Speicher
	calls []time.Time
}

func (v *Voice) register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/assistant/transcribe", v.transcribe)
	mux.HandleFunc("POST /api/assistant/speak", v.speak)
}

func (v *Voice) now() time.Time {
	if v.Now != nil {
		return v.Now()
	}
	return time.Now()
}

func (v *Voice) base() string {
	if v.BaseURL != "" {
		return v.BaseURL
	}
	return "https://api.elevenlabs.io"
}

func (v *Voice) client() *http.Client {
	if v.Client != nil {
		return v.Client
	}
	return http.DefaultClient
}

func (v *Voice) today() string {
	loc := v.Location
	if loc == nil {
		loc = time.Local
	}
	return v.now().In(loc).Format(time.DateOnly)
}

// allow prüft Rate-Limit und Tagesbudget: chars > 0 fürs Vorlesen, chars == 0 für eine Spracherkennung.
func (v *Voice) allow(chars int) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	n := v.now()
	if d := v.today(); d != v.day {
		v.day, v.used, v.heard = d, 0, 0
	}
	if chars > 0 && v.used+chars > v.DailyChars {
		return errVoiceBudget
	}
	if chars == 0 && v.heard >= voiceMaxTranscribesPerDay {
		return errVoiceHeard
	}
	cut := n.Add(-time.Minute)
	v.calls = slices.DeleteFunc(v.calls, func(t time.Time) bool { return t.Before(cut) })
	if len(v.calls) >= voicePerMinute {
		return errVoiceRate
	}
	v.calls = append(v.calls, n)
	v.used += chars
	if chars == 0 {
		v.heard++
	}
	return nil
}

// refund bucht Zeichen eines fehlgeschlagenen Vorlesens zurück, solange derselbe Tag gilt.
func (v *Voice) refund(chars int) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.today() == v.day {
		v.used = max(0, v.used-chars)
	}
}

func voiceFail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func (v *Voice) transcribe(w http.ResponseWriter, r *http.Request) {
	longTransfer(w) // Upload übers Mobilnetz plus bis zu voiceTimeout bei ElevenLabs
	r.Body = http.MaxBytesReader(w, r.Body, voiceMaxAudioBytes+1<<16)
	if err := r.ParseMultipartForm(voiceMaxAudioBytes); err != nil {
		voiceFail(w, http.StatusBadRequest, "Aufnahme fehlt oder ist zu groß.")
		return
	}
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	file, hdr, err := r.FormFile("audio")
	if err != nil {
		voiceFail(w, http.StatusBadRequest, "Aufnahme fehlt.")
		return
	}
	defer file.Close()
	if err := v.allow(0); err != nil {
		voiceFail(w, http.StatusTooManyRequests, err.Error())
		return
	}

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("model_id", v.STTModel)
	_ = mw.WriteField("tag_audio_events", "false")
	if lang := r.FormValue("lang"); langCode.MatchString(lang) {
		_ = mw.WriteField("language_code", lang)
	}
	ct := hdr.Header.Get("Content-Type")
	if ct == "" {
		ct = "application/octet-stream"
	}
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", `form-data; name="file"; filename="aufnahme`+audioExt(ct)+`"`)
	h.Set("Content-Type", ct)
	part, _ := mw.CreatePart(h)
	if _, err := io.Copy(part, file); err != nil {
		writeError(w, err)
		return
	}
	_ = mw.Close()

	res, err := v.call(r.Context(), "/v1/speech-to-text", mw.FormDataContentType(), &body)
	if err != nil {
		voiceFail(w, http.StatusBadGateway, err.Error())
		return
	}
	defer res.Body.Close()
	var out struct {
		Text string `json:"text"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); err != nil {
		slog.Error("ElevenLabs: Antwort unlesbar", "err", err)
		voiceFail(w, http.StatusBadGateway, "Die Spracherkennung hat unerwartet geantwortet.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"text": strings.TrimSpace(out.Text)})
}

func (v *Voice) speak(w http.ResponseWriter, r *http.Request) {
	longTransfer(w)
	var in struct {
		Text string `json:"text"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	text := speakable(in.Text)
	if text == "" {
		voiceFail(w, http.StatusBadRequest, "Kein Text zum Vorlesen.")
		return
	}
	chars := utf8.RuneCountInString(text)
	if err := v.allow(chars); err != nil {
		voiceFail(w, http.StatusTooManyRequests, err.Error())
		return
	}
	payload, _ := json.Marshal(map[string]string{"text": text, "model_id": v.TTSModel})
	res, err := v.call(r.Context(), "/v1/text-to-speech/"+v.VoiceID+"?output_format=mp3_44100_64", "application/json", bytes.NewReader(payload))
	if err != nil {
		if r.Context().Err() == nil { // abgebrochen: ElevenLabs hat womöglich schon erzeugt und berechnet
			v.refund(chars)
		}
		voiceFail(w, http.StatusBadGateway, err.Error())
		return
	}
	defer res.Body.Close()
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = io.Copy(w, res.Body)
}

// call schickt eine Anfrage an ElevenLabs; Fehler sind Texte für den Nutzer, Details landen im Log.
func (v *Voice) call(ctx context.Context, path, contentType string, body io.Reader) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.base()+path, body)
	if err != nil {
		cancel()
		return nil, err
	}
	req.Header.Set("xi-api-key", v.Key)
	req.Header.Set("Content-Type", contentType)
	res, err := v.client().Do(req)
	if err != nil {
		cancel()
		slog.Error("ElevenLabs nicht erreichbar", "err", err)
		return nil, errors.New("ElevenLabs ist gerade nicht erreichbar. Prüf die Internetverbindung des Servers.")
	}
	if res.StatusCode/100 != 2 {
		detail, _ := io.ReadAll(io.LimitReader(res.Body, 2000))
		res.Body.Close()
		cancel()
		slog.Error("ElevenLabs", "status", res.StatusCode, "body", string(detail))
		return nil, errors.New(elevenError(res.StatusCode))
	}
	res.Body = cancelOnClose{res.Body, cancel}
	return res, nil
}

type cancelOnClose struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (c cancelOnClose) Close() error {
	err := c.ReadCloser.Close()
	c.cancel()
	return err
}

func elevenError(status int) string {
	switch {
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		return "Der ElevenLabs-Key gilt nicht (mehr) oder das Guthaben ist leer."
	case status == http.StatusTooManyRequests:
		return "Das Limit bei ElevenLabs ist erreicht. Versuch es später noch einmal."
	case status >= 500:
		return "ElevenLabs ist gerade überlastet. Versuch es in ein paar Minuten noch einmal."
	default:
		return fmt.Sprintf("ElevenLabs hat die Anfrage abgelehnt (%d).", status)
	}
}

// audioExt gibt der Aufnahme die Endung ihres Formats (Chrome: webm, Safari: mp4).
func audioExt(contentType string) string {
	for _, ext := range []string{"webm", "mp4", "ogg", "wav", "mpeg"} {
		if strings.Contains(contentType, ext) {
			return "." + ext
		}
	}
	return ""
}

var (
	mdNoise = strings.NewReplacer("**", "", "__", "", "`", "")
	// Aufzählungs-, Zitat- und Überschriftszeichen nur am Zeilenanfang: „14:00 - 15:00“ und „#3“ bleiben.
	mdLineStart = regexp.MustCompile(`(?m)^[ \t]*(?:[-*>]|#+)[ \t]+`)
)

// speakable entfernt Markdown-Zeichen, die sonst mitgesprochen würden, und kürzt auf voiceMaxSpeakRunes.
func speakable(s string) string {
	s = strings.TrimSpace(mdNoise.Replace(mdLineStart.ReplaceAllString(s, "")))
	if utf8.RuneCountInString(s) > voiceMaxSpeakRunes {
		s = string([]rune(s)[:voiceMaxSpeakRunes]) + " …"
	}
	return s
}
