# Review: Jarvis (Chat, Sprache, Kugel), Erklär-Check, Wiederholungen – 2026-11-24

Branch `feat/nacht-verbesserungen` gegen `main`, plus uncommitteter Modellwechsel auf Haiku in `config.go`.

## Status der Fixes (2026-11-24)
Behoben, mit Tests wo sinnvoll: #1–#12, #14–#17, #21. Gates grün: `go test ./...`, `pnpm type-check`, `pnpm test`, `pnpm build`, `make e2e`.
- #1 `longTransfer(w)` in chat, transcribe und speak; Test mit echter 100-ms-WriteTimeout.
- #3 Rate-Limit einmal pro Nachricht, Budget pro Runde; ist das Budget mittendrin leer, kommen angelegte Vorschläge mit Hinweis an (200).
- #5 Spracherkennung: höchstens 300 pro Tag (Konstante `voiceMaxTranscribesPerDay`).
- #21 Cache-Reads zählen mit 1/10 fürs Budget; `detail` im Log zeigt `cache_read`/`cache_write`. Haiku 5.5 cacht ab 512 Tokens, unterstützt `effort` und Auto-Cache.
- #13 nur der Text: Bei internem Fehler sagt die Antwort, dass der Vorschlag verbraucht ist. Wiedereinstellen ist bewusst weggelassen, ein zweites Ausführen wäre nicht sicher.
- #19 nur `assistant_log`: beim Start werden Einträge älter als 90 Tage gelöscht. `deleted_source_keys` bleibt (keine Zeitspalte, Löschen brächte gelöschte Aufgaben zurück, Zeilen sind winzig).
- #18 bewusst gelassen: Die Route ist der einzige Zugang zum Audit-Log (per Token abrufbar). Eine Anzeige wäre ein neues Feature.
- #20 akzeptiert: Titel bleiben deutsch.

## Top 3 zuerst
1. **WriteTimeout 30 s kappt Jarvis**: Chat mit Tool-Runden, Vorlesen und Transkribieren können länger laufen. Der Client meldet dann „Backend nicht erreichbar“, die Tokens sind trotzdem bezahlt und die Vorschläge verwaist.
2. **Eine lange Antwort legt den Chat lahm**: Liegt eine Assistant-Nachricht im Verlauf über 8000 Zeichen, lehnt das Backend jeden weiteren Request mit 400 ab. Das bleibt auch nach Neuladen so (sessionStorage), bis „Verlauf leeren“.
3. **Das Rate-Limit zählt Modellrunden, nicht Nachrichten**: Eine Nachricht verbraucht bis zu 6 der 10 Slots pro Minute. Die nächste bricht dann mitten im Loop mit 429 ab, angelegte Vorschläge gehen verloren und die Tokens sind ausgegeben. Im Gesprächsmodus passiert das schnell.

## Findings
| # | Schwere | Kategorie | Ort | Problem | Fix |
|---|---------|-----------|-----|---------|-----|
| 1 | Hoch | Bug | `cmd/server/main.go:459`, `api/assistant.go:144`, `api/voice.go:104,160` | `WriteTimeout: 30s` gilt auch für chat/speak/transcribe. Bis zu 6 Claude-Runden oder `voiceTimeout` 60 s → Verbindung bricht ab, der Handler läuft weiter, Tokens und Vorschläge sind weg. Ein erneuter Versuch kostet doppelt. Der Client hat keinen eigenen Timeout. | Am Anfang der drei Handler `http.NewResponseController(w).SetWriteDeadline(time.Now().Add(3*time.Minute))`, wie in `notes.go:235` |
| 2 | Hoch | Bug | `api/assistant.go:186`, `AssistantPanel.vue:124` | Assistant-Antworten werden ungekürzt zurückgeschickt. Ab 8000 Runen (leicht erreichbar bei MaxTokens 16000, auch über den Pfad „…(abgeschnitten)“) → 400 bei jeder weiteren Nachricht. Die Meldung „Nachricht leer oder länger als 8000“ führt in die Irre. Dasselbe gilt für Diktat, das an den Entwurf angehängt wird (umgeht `maxlength`). | Server: Assistant-Turns kürzen statt ablehnen. Client: beim Senden auf 8000 kürzen. Diktat-Anhang begrenzen |
| 3 | Mittel | Bug | `api/assistant.go:216-235,282` | `allow()` läuft pro Runde. Eine zweite Tool-Nachricht in derselben Minute bekommt 429 mitten im Loop. Bereits angelegte Vorschläge kommen nie zum Client, belegen aber bis zu 15 min Plätze vom Limit 20 | Rate-Limit einmal pro Chat-Nachricht in `handleChat` prüfen, in der Runde nur das Budget |
| 4 | Mittel | Sicherheit | `api/assistant.go:631,747` | Die Bestätigung zeigt nur Titel und Datum. Beschreibung, Ort, Fälligkeit (Termin) und Schätzung werden ungesehen geschrieben. Eingeschleuster Text (z. B. aus einem ICS-Termin) landet so unbemerkt in den Daten, was dem Sicherheitsmodell im Dateikopf widerspricht | Alle gesetzten Felder (gekürzt) in `summary` aufnehmen |
| 5 | Mittel | Feature fehlt | `api/voice.go:117` | Spracherkennung (Scribe) läuft mit `allow(0)` ohne Tagesbudget, nur mit 20/min. ElevenLabs berechnet auch STT | Tagesdeckel für Anfragen oder Audio-Bytes, wie `DailyChars` |
| 6 | Mittel | Bug | `api/assistant.go:377-391` | `claudeError` macht aus 400/404 „nicht erreichbar“. Eine falsche `KAIRO_ASSISTANT_MODEL` sieht dann wie ein Ausfall aus. Relevant durch den uncommitteten Wechsel auf `claude-haiku-5-5` | Eigener Fall 400/404: „Anfrage abgelehnt, Modell-ID prüfen“ |
| 7 | Mittel | Edge Case | `api/assistant.go:238,303` | Das Token-Log nutzt den Request-ctx. Bricht der Nutzer genau nach der Antwort ab, schlägt das INSERT fehl → Tokens zählen nicht fürs Budget | `a.log(context.WithoutCancel(ctx), …)` |
| 8 | Niedrig | Bug | `AssistantPanel.vue:270`, `:113` | Gespräch: Ist `busy` gesetzt (z. B. gleichzeitig getippt und gesendet), verwirft `send(text)` das Transkript still. Das Gespräch bleibt an, hört aber nicht mehr zu | In `listen()` bei `busy` den Text in den Entwurf legen oder `endTalk()` |
| 9 | Niedrig | Edge Case | `api/voice.go:249` | `speakable` entfernt `"- "`, `"* "` und `"#"` überall: „14:00 - 15:00“ → „14:00 15:00“, „#3“ → „3“ | Nur am Zeilenanfang: `(?m)^\s*([-*>]\|#+)\s+` |
| 10 | Niedrig | Edge Case | `api/voice.go:84` | Der Budget-Tag wechselt in der Prozess-Zeitzone (in `kairo.service` ist kein TZ gesetzt), nicht in `cfg.Location`. Die Meldung sagt „ab Mitternacht“ | `n.In(loc)` übergeben |
| 11 | Niedrig | Edge Case | `api/voice.go:96,172` | Zeichen werden vor dem Aufruf abgebucht. Ein fehlgeschlagenes TTS verbraucht trotzdem Budget | Bei Fehler zurückbuchen |
| 12 | Niedrig | Edge Case | `api/assistant.go:557` | `to.Sub(from) > 31*24h`: Bei Ende der Sommerzeit wird ein gültiger Zeitraum von 31 Tagen abgelehnt. Durch das inklusive `to` sind 32 Tage erlaubt | `to.After(from.AddDate(0,0,30))` |
| 13 | Niedrig | Edge Case | `api/assistant.go:439-446` | `takePending` löscht den Vorschlag vor `run`. Ein vorübergehender DB-Fehler ist dann nicht wiederholbar, nur „frag Jarvis noch einmal“ | Bei Fehlern, die keine Validierung sind, wieder einstellen (oder so lassen, aber den Text anpassen) |
| 14 | Niedrig | Bug | `api/assistant.go:239` | Args werden bytegenau gekürzt und können UTF-8 zerschneiden → ungültiger Text im Log | Kürzen an einer Runengrenze |
| 15 | Niedrig | Bug | `AssistantPanel.vue:288,307` | `stopSpeaking()` setzt `onended = null` → die Blob-URL wird nie freigegeben (Speicherleck bei häufigem Abbrechen) | URL in einer Variablen halten, in `stopSpeaking` freigeben |
| 16 | Niedrig | Edge Case | `AssistantPanel.vue:372,339` | „Verlauf leeren“ geht auch während `busy`. Die Antwort landet dann allein im leeren Verlauf | Button bei `busy` deaktivieren |
| 17 | Niedrig | Edge Case | `AssistantPanel.vue:29` | Abgelaufene Vorschläge erkennt nur `load()`. Bei offenem Panel bleibt „Ausführen“ nach 15 min klickbar und endet in einem Fehler | Beim Klick `Date.now()-at > TTL` prüfen |
| 18 | Niedrig | Feature fehlt | `api/assistant.go:101` | `GET /api/assistant/log` hat keinen Aufrufer im Frontend (Audit-Log ist nicht sichtbar) | Anzeige in den Einstellungen oder Route streichen |
| 19 | Niedrig | Feature fehlt | `migrations/0030`, `0029` | `assistant_log` und `deleted_source_keys` wachsen unbegrenzt | Beim Start Einträge älter als 90 Tage löschen |
| 20 | Niedrig | Edge Case | `service/explain.go:17` | Titel „5 Min erklären: “ (und „Wiederholen: “) sind fest deutsch, bei englischer UI ebenso | Akzeptieren oder über die Sprache übersetzen |
| 21 | Verdacht | Kosten | `api/assistant.go:272,293,303` | Mit Haiku liegt Tools+System eventuell unter der Mindestlänge für den Cache, dann cacht nichts. Nicht prüfbar, weil das Log nur die Summe der Tokens speichert. Außerdem zählt das Budget Cache-Reads (10 % Preis) voll | `CacheReadInputTokens` getrennt loggen, im Budget gewichten |

## Tests
| Bereich | Vorhanden | Fehlt | Priorität |
|---------|-----------|-------|-----------|
| `api/assistant.go` (24 % Coverage im Paketlauf) | Prompt-Injection → nur Vorschlag, unbekannte Tools/Args, Budget/Runden, Validierung, `claudeError` | confirm/reject-Handler (abgelaufen, doppelt, run-Fehler), 429/503-Mapping in `handleChat`, lange Assistant-Turns (#2), Rate-Limit über mehrere Nachrichten (#3) | Hoch |
| `api/voice.go` | transcribe, lang, speak, Budget, Upstream-Fehler, Kürzen | Größenlimit (413/400), Tageswechsel, Budget nach Fehler, Markdown-Filter mit Bindestrich-Zeiten | Mittel |
| `AssistantPanel.vue` | nichts | Komponententest: Abbrechen stellt Entwurf wieder her, Verlauf beginnt mit „user“, `load()` setzt busy/alte auf expired, `clearJarvis` | Mittel |
| `lib/voice.ts` | `silence()` | `record()` nur manuell testbar, ok | Niedrig |
| E2E | nichts zu Jarvis | Smoke: Panel öffnet sich nur bei `status` 200, Vorschlag bestätigen (Fake-Model nötig) | Niedrig |
| Erklär-Check / Wiederholungen | Unit: Sync idempotent, expire, Lerntag | Repository-Test `CreateIfNew` mit Grabstein und Papierkorb, `CancelUntouched` lässt angefasste stehen | Mittel |
| Server-Timeouts | nichts | Test, dass chat/speak eine Write-Deadline über 30 s setzen (#1) | Hoch |

## Nicht geprüft
- Uncommittete UI-Änderungen (Notizen, TasksView, design.css), `deploy.sh`, Caddyfile und `https-cert.sh` nur gestreift. `sameOrigin` akzeptiert `https://`, das passt hinter Caddy.
- `JarvisOrb.vue` nur auf Aufräumen (rAF) und reduced-motion geprüft, nicht visuell.
- Keine echten Aufrufe an Claude oder ElevenLabs. Ob Haiku 5.5 hier cacht (#21), ist offen.
- Frontend-Tests und e2e nicht ausgeführt, nur die Go-Tests für Assistant/Voice (grün).
