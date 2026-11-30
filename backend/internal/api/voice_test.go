package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
	"time"
)

// fakeEleven merkt sich die letzte Anfrage und antwortet wie ElevenLabs (oder mit status).
func fakeEleven(t *testing.T, status int) (*httptest.Server, *http.Request, *[]byte) {
	t.Helper()
	var last http.Request
	var body []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		last = *r
		body, _ = io.ReadAll(r.Body)
		if status != http.StatusOK {
			http.Error(w, `{"detail":"nope"}`, status)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/v1/speech-to-text") {
			_, _ = w.Write([]byte(`{"text":" Plane morgen Statistik. "}`))
			return
		}
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = w.Write([]byte("MP3"))
	}))
	t.Cleanup(srv.Close)
	return srv, &last, &body
}

func voiceMux(v *Voice) *http.ServeMux {
	mux := http.NewServeMux()
	v.register(mux)
	return mux
}

func newVoice(base string) *Voice {
	return &Voice{Key: "k", VoiceID: "vid", STTModel: "scribe_v3", TTSModel: "eleven_v4_turbo", DailyChars: 100, BaseURL: base}
}

func audioRequest(t *testing.T, lang string) *http.Request {
	t.Helper()
	var b bytes.Buffer
	mw := multipart.NewWriter(&b)
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", `form-data; name="audio"; filename="blob"`)
	h.Set("Content-Type", "audio/webm;codecs=opus")
	fw, _ := mw.CreatePart(h)
	_, _ = fw.Write([]byte("OPUS"))
	_ = mw.WriteField("lang", lang)
	_ = mw.Close()
	r := httptest.NewRequest(http.MethodPost, "/api/assistant/transcribe", &b)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	return r
}

func TestVoiceTranscribe(t *testing.T) {
	srv, last, body := fakeEleven(t, http.StatusOK)
	w := httptest.NewRecorder()
	voiceMux(newVoice(srv.URL)).ServeHTTP(w, audioRequest(t, "de"))
	if w.Code != http.StatusOK {
		t.Fatalf("status %d: %s", w.Code, w.Body)
	}
	var out map[string]string
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	if out["text"] != "Plane morgen Statistik." {
		t.Fatalf("text %q", out["text"])
	}
	if last.Header.Get("xi-api-key") != "k" {
		t.Fatal("Key fehlt")
	}
	for _, want := range []string{"scribe_v3", `name="language_code"`, "OPUS", `filename="aufnahme.webm"`} {
		if !bytes.Contains(*body, []byte(want)) {
			t.Fatalf("Anfrage an ElevenLabs ohne %q", want)
		}
	}
}

func TestVoiceTranscribeIgnoresBadLang(t *testing.T) {
	srv, _, body := fakeEleven(t, http.StatusOK)
	w := httptest.NewRecorder()
	voiceMux(newVoice(srv.URL)).ServeHTTP(w, audioRequest(t, "de&x=1"))
	if w.Code != http.StatusOK || bytes.Contains(*body, []byte("language_code")) {
		t.Fatalf("status %d, Sprache trotzdem gesendet: %v", w.Code, bytes.Contains(*body, []byte("language_code")))
	}
}

func TestVoiceSpeak(t *testing.T) {
	srv, last, body := fakeEleven(t, http.StatusOK)
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/api/assistant/speak", strings.NewReader(`{"text":"**Morgen** 9:00"}`))
	voiceMux(newVoice(srv.URL)).ServeHTTP(w, r)
	if w.Code != http.StatusOK || w.Body.String() != "MP3" || w.Header().Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("status %d, %q", w.Code, w.Body)
	}
	if last.URL.Path != "/v1/text-to-speech/vid" {
		t.Fatalf("Pfad %s", last.URL.Path)
	}
	var sent map[string]string
	_ = json.Unmarshal(*body, &sent)
	if sent["text"] != "Morgen 9:00" || sent["model_id"] != "eleven_v4_turbo" {
		t.Fatalf("gesendet %v", sent)
	}
}

func TestVoiceSpeakBudget(t *testing.T) {
	srv, _, _ := fakeEleven(t, http.StatusOK)
	v := newVoice(srv.URL)
	mux := voiceMux(v)
	speak := func(text string) int {
		w := httptest.NewRecorder()
		b, _ := json.Marshal(map[string]string{"text": text})
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/assistant/speak", bytes.NewReader(b)))
		return w.Code
	}
	if c := speak(strings.Repeat("a", 90)); c != http.StatusOK {
		t.Fatalf("erstes Vorlesen: %d", c)
	}
	if c := speak(strings.Repeat("a", 20)); c != http.StatusTooManyRequests {
		t.Fatalf("über Budget: %d", c)
	}
}

func TestVoiceUpstreamError(t *testing.T) {
	srv, _, _ := fakeEleven(t, http.StatusUnauthorized)
	w := httptest.NewRecorder()
	voiceMux(newVoice(srv.URL)).ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/assistant/speak", strings.NewReader(`{"text":"Hallo"}`)))
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "Key") {
		t.Fatalf("status %d: %s", w.Code, w.Body)
	}
}

func TestSpeakableTruncates(t *testing.T) {
	s := speakable(strings.Repeat("ä", voiceMaxSpeakRunes+10))
	if !strings.HasSuffix(s, " …") || len([]rune(s)) != voiceMaxSpeakRunes+2 {
		t.Fatalf("Länge %d", len([]rune(s)))
	}
}

func TestSpeakableKeepsInlineDashes(t *testing.T) {
	for in, want := range map[string]string{
		"14:00 - 15:00":        "14:00 - 15:00",
		"Aufgabe #3":           "Aufgabe #3",
		"- Punkt\n## Titel":    "Punkt\nTitel",
		"> Zitat mit **fett**": "Zitat mit fett",
	} {
		if got := speakable(in); got != want {
			t.Errorf("speakable(%q) = %q, erwartet %q", in, got, want)
		}
	}
}

// Ein fehlgeschlagenes Vorlesen kostet kein Budget.
func TestVoiceSpeakRefundsOnError(t *testing.T) {
	srv, _, _ := fakeEleven(t, http.StatusBadGateway)
	v := newVoice(srv.URL)
	mux := voiceMux(v)
	for range 3 {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/assistant/speak", strings.NewReader(`{"text":"`+strings.Repeat("a", 90)+`"}`)))
		if w.Code != http.StatusBadGateway {
			t.Fatalf("status %d: %s", w.Code, w.Body)
		}
	}
}

// Das Tagesbudget beginnt um Mitternacht in der eingestellten Zeitzone, nicht in der des Prozesses.
func TestVoiceBudgetDayInLocation(t *testing.T) {
	berlin, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Skip(err)
	}
	now := time.Date(2026, 11, 24, 22, 30, 0, 0, time.UTC) // 23:30 in Berlin
	v := &Voice{DailyChars: 100, Location: berlin, Now: func() time.Time { return now }}
	if err := v.allow(90); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Hour) // 00:30 in Berlin, in UTC noch derselbe Tag
	if err := v.allow(90); err != nil {
		t.Fatalf("neuer Tag in Berlin, trotzdem: %v", err)
	}
}

func TestVoiceTranscribeDailyCap(t *testing.T) {
	v := &Voice{DailyChars: 100}
	v.day, v.heard = v.today(), voiceMaxTranscribesPerDay
	if err := v.allow(0); !errors.Is(err, errVoiceHeard) {
		t.Fatalf("err = %v", err)
	}
}
