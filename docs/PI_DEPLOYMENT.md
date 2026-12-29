# Kairo auf dem Raspberry Pi (nur über Tailscale)

Kairo läuft auf dem Pi als systemd-Dienst und lauscht nur auf
`127.0.0.1:8742`. Tailscale stellt es im eigenen Tailnet per HTTPS bereit;
im Heimnetz oder Internet ist es nicht erreichbar. Login ist auf dem Pi
immer an (`KAIRO_AUTH=true`). Lokal am Laptop bleibt Kairo ohne Anmeldung.

```text
Laptop/Handy ──Tailscale──▶ https://kairo.<tailnet> ──▶ 127.0.0.1:8742 (Kairo, Login)
```

## Voraussetzung: Tailscale auf dem Pi

Tailscale auf Pi, Laptop und Handy installieren und im selben Tailnet anmelden.
In der Tailscale-Konsole MagicDNS und HTTPS-Zertifikate einschalten. Danach Kairo bereitstellen:

```sh
sudo tailscale serve --bg --https=443 http://127.0.0.1:8742
```

Kairo ist dann unter `https://<pi-name>.<tailnet>` erreichbar. Diese Adresse in `.env` als `ADRESSE`
eintragen. Ohne `ADRESSE` geht `deploy.sh` von einem eigenen Namen `https://kairo.<tailnet>` aus,
wie ihn ein kleiner Proxy mit eigenem Tailscale-Knoten je App bereitstellt.

Tailscale bringt gültige Zertifikate mit, ein eigenes ist nicht nötig. Kairo hat genau ein Konto,
ein zweiter Nutzer bekommt keinen eigenen Bereich.

## Deployen

Vom Laptop aus, im Repository:

```sh
cp .env.example .env   # einmalig: PI=<benutzer>@<pi-host> eintragen
make deploy            # oder direkt: PI=<benutzer>@<pi-host> ./deploy.sh
```

Auf dem Pi sind die Selbst-Updates aus (`kairo update` verweist auf dieses
Skript, die WebUI bietet sie dort nicht an); neue Fassungen kommen so auf den
Pi. Auf dem Laptop holt `kairo update` bzw. Einstellungen → System die neue
Fassung direkt von GitHub.

Das Skript prüft die Architektur des Pi (`armv6l`, `armv7l`, `aarch64`)
und baut WebUI und Binary, kopiert alles nach `~/kairo` und installiert
`scripts/kairo.service` als systemweiten Dienst. Zum Schluss ruft es Kairo über
die Tailscale-Adresse auf und meldet, wenn sie nicht antwortet. Daten liegen in
`~/kairo/data`, Notizen in `~/kairo/notes`. Bei jedem Start legt Kairo
ein Backup an.

## Erstes Konto

Tailscale einschalten und `https://kairo.<tailnet>/setup` öffnen. Das erste Konto
kann jeder anlegen, der Kairo erreicht. Danach ist die Registrierung
geschlossen (`403`), weitere Anmeldungen laufen über `/login`. Passwort:
mindestens 8 Zeichen.

## Extension und Menüleiste gegen den Pi

Beide melden sich mit dem API-Token aus `~/.config/kairo/token` an, nicht
über den Login. Am einfachsten bekommt der Pi dasselbe Token wie der
Laptop, dann funktionieren beide Instanzen ohne Umstellen:

```sh
scp ~/.config/kairo/token <benutzer>@<pi-host>:.config/kairo/token
ssh -t <benutzer>@<pi-host> sudo systemctl restart kairo
```

- Extension: Einstellung `kairo.backendUrl` auf `https://kairo.<tailnet>`.
- Menüleiste: `KAIRO_URL=https://kairo.<tailnet>`.

## Backup auf den Mac

Kairo sichert die Datenbank beim Start nach `~/kairo/data/backups`, also
auf dieselbe SD-Karte. `scripts/pi-backup.sh` holt Datenbank und Notizen
auf den Mac nach `~/Backups/kairo-pi` (Time Machine sichert das mit):

```sh
PI=<benutzer>@<pi-host> ./scripts/pi-backup.sh           # einmal
PI=<benutzer>@<pi-host> ./scripts/pi-backup.sh install   # täglich 12:00 (launchd)
./scripts/pi-backup.sh uninstall
```

Die Datenbank kommt als konsistente Kopie (`kairo backup`, geht auch bei
laufendem Dienst) nach `db/`, die neuesten 30 bleiben. Notizen werden nach
`notes/` kopiert, ohne Löschen: was auf dem Pi verschwindet, bleibt hier.
ssh zum Pi muss ohne Abfrage gehen (Schlüssel mit `ssh-add --apple-use-keychain`);
Fehler stehen in `~/Library/Logs/kairo-pi-backup.log`.

Wiederherstellen: Dienst stoppen, Datei hochladen, `kairo restore`, starten.
`kairo restore` prüft, dass die Datei eine SQLite-Datenbank ist und der Port
frei ist (Kairo also nicht läuft). Die bisherige Datenbank samt WAL-Resten
bleibt als `kairo.db.before-restore-<zeit>` daneben liegen.

```sh
ssh -t <benutzer>@<pi-host> sudo systemctl stop kairo
scp ~/Backups/kairo-pi/db/kairo-<datum>.db <benutzer>@<pi-host>:kairo/restore.db
ssh <benutzer>@<pi-host> <kairo-binary> restore kairo/restore.db   # mit denselben KAIRO_*-Variablen wie der Dienst
ssh -t <benutzer>@<pi-host> sudo systemctl start kairo
```

## Einstellungen

| Variable | Pi-Wert | Bedeutung |
|---|---|---|
| `KAIRO_HOST` | `127.0.0.1` | Bind-Adresse. Bei allem außer `127.0.0.1` ist Login automatisch an |
| `KAIRO_AUTH` | `true` | Erzwingt Login auch bei `127.0.0.1`, hier hinter Tailscale |
| `KAIRO_COOKIE_SECURE` | `true` | `true` nur hinter einem HTTPS-Reverse-Proxy. Kairo selbst spricht HTTP |
| `KAIRO_SESSION_TTL` | – | Gültigkeit einer Anmeldung, Standard `720h` |
| `KAIRO_NTFY_URL` | `http://127.0.0.1:<ntfy-port>` | ntfy-Server (auf dem Pi, nicht ntfy.sh). Mit Topic aktiviert es Erinnerungen |
| `KAIRO_NTFY_TOPIC` | `<topic>` | Langes, zufälliges Topic für die Erinnerungen (Vorlauf `KAIRO_NTFY_LEAD`) |
| `KAIRO_NTFY_LEAD` | `10m` | Vorlauf, mit dem einmal vor Beginn von Aufgaben/Terminen erinnert wird (`0` = bei Beginn). Ohne Variable in der WebUI unter Einstellungen → Zeit & Kalender änderbar |
| `KAIRO_NTFY_DIGEST` | `08:00` | Uhrzeit der täglichen Meldung „Heute fällig“ mit dem Überfälligen und dem Ziel des Tages; `off` schaltet sie ab |
| `KAIRO_NTFY_WEEKLY` | `19:00` | Sonntags: Wochenbilanz (Stunden, Erledigtes, Gewohnheiten, Projekte) im Vergleich zur Vorwoche; `off` schaltet sie ab |
| `KAIRO_NTFY_JOURNAL` | `21:00` | Abends: Frage nach „3 Dinge heute“, nur wenn es für heute noch keinen Journal-Eintrag gibt; `off` schaltet sie ab |
| `KAIRO_ASSISTANT_KEY_FILE` | – | Datei mit dem Anthropic-API-Key für Jarvis, Standard `~/.config/kairo/anthropic_key`. Fehlt sie, ist Jarvis aus |
| `KAIRO_ASSISTANT_MODEL` | – | Claude-Modell, Standard `claude-haiku-5-5` (günstig); `claude-sonnet-5-5` für mehr Urteilsvermögen |
| `KAIRO_ASSISTANT_DAILY_TOKENS` | – | Token-Budget pro Tag, Standard `300000`; `0` schaltet Jarvis ab |
| `KAIRO_VOICE_KEY_FILE` | – | Datei mit dem ElevenLabs-Key für Sprache in Jarvis, Standard `~/.config/kairo/elevenlabs_key`. Fehlt sie, gibt es keine Sprache |
| `KAIRO_VOICE_ID` | – | ElevenLabs-Stimme, Standard `JBFqnCBsd6RMkjVDRZzb` (George) |
| `KAIRO_VOICE_MODEL` | – | Sprachmodell fürs Vorlesen, Standard `eleven_v4_turbo`; günstiger: `eleven_flash_v2_5` |
| `KAIRO_VOICE_DAILY_CHARS` | – | Vorgelesene Zeichen pro Tag, Standard `30000`; `0` schaltet Sprache ab |

## Jarvis (Assistent, ⌘J)

Jarvis beantwortet Fragen zu Aufgaben, Kalender und Gewohnheiten über die Claude API und schlägt Änderungen vor.
Was er für eine Frage liest, geht an Anthropic. Notizen liest er im Chat nicht; auf der Lernseite geht eine Datei
(Notiz oder PDF) erst an Anthropic, wenn du dort auf „Überblick und Quiz erstellen“ oder „Neu erstellen“ klickst.
Liegen Altklausuren im Ordner des Fachs, gehen dabei einmalig bis zu vier davon mit. Eine eingetippte Lösung
geht bei „Prüfen“ an Anthropic.

Einrichten auf dem Pi (als Benutzer des Dienstes):

```bash
install -m 600 /dev/null ~/.config/kairo/anthropic_key && nano ~/.config/kairo/anthropic_key
```

Danach den Dienst neu starten. Ist die Datei für Gruppe oder andere lesbar, bleibt Jarvis aus (Warnung im Log).
Den Key in der Anthropic-Konsole in einem eigenen Workspace mit Ausgabenlimit anlegen.

Sicherheit:
- Nur feste Tools: lesen (Tag, Aufgaben, Termine, Gewohnheiten) und vorschlagen (Aufgabe anlegen/ändern, Termin anlegen, Gewohnheit abhaken). Kein Löschen, keine Dateien, kein Netz.
- Schreibende Tools führt der Server nie im Chat aus. Sie werden als Vorschlag gemerkt (15 Minuten, Einmal-ID) und laufen erst, wenn du im Panel auf „Ausführen“ klickst.
- Höchstens 6 Modellanfragen pro Nachricht, 10 pro Minute, Tages-Token-Budget.
- Jeder Aufruf steht im Audit-Log (`GET /api/assistant/log`, Tabelle `assistant_log`).
- Das SDK ignoriert `ANTHROPIC_*`-Umgebungsvariablen und `ant`-Profile; der Key geht nur an `api.anthropic.com`.

### Sprache (ElevenLabs)

Mit Sprache kannst du Jarvis diktieren (Mikrofon neben „Senden“), dir Antworten vorlesen lassen (Lautsprecher an der Antwort)
oder mit „Gespräch“ reden: Jarvis liest die Antwort vor und hört danach wieder zu. Nach rund 1,5 s Pause gilt ein Satz
als fertig; sagst du 8 s lang nichts, endet das Gespräch. Vorschläge bestätigst du auch im Gespräch per Klick.

```bash
install -m 600 /dev/null ~/.config/kairo/elevenlabs_key && nano ~/.config/kairo/elevenlabs_key
```

Danach den Dienst neu starten. Den Key in ElevenLabs nur mit den Rechten für Text to Speech und Speech to Text anlegen.

- Aufnahmen und vorgelesene Antworten gehen an ElevenLabs. Der Key bleibt auf dem Pi; der Browser spricht nur mit Kairo.
- Erkennung mit `scribe_v3`, Vorlesen höchstens 3000 Zeichen pro Antwort, 20 Sprachanfragen pro Minute und das Tagesbudget
  `KAIRO_VOICE_DAILY_CHARS`. Der Zähler liegt im Speicher und beginnt nach einem Neustart von vorn.
- **Das Mikrofon braucht HTTPS** (über die Tailscale-Adresse gegeben). Über `http://`
  ist der Mikrofon-Knopf ausgegraut und „Gespräch“ ausgeblendet; Vorlesen geht trotzdem.

## Schnelles Erfassen vom iPhone

Ein Kurzbefehl öffnet Kairo mit fertigem Text. Dort speichert ein Tipp auf „Als Aufgabe“ oder „Als Idee“ (Ideen landen in der Notiz `Ideen.md`, neueste oben).

In der App „Kurzbefehle“ drei Aktionen anlegen:

1. „Nach Eingabe fragen“ (Typ Text; Diktat geht über die Tastatur)
2. „URL codieren“ mit der Eingabe aus Schritt 1
3. „URL öffnen“ mit `https://kairo.<tailnet>/tasks?new=1&text=<codierter Text>`

- Dieselbe Adresse nehmen wie die App auf dem Home-Bildschirm. Eine andere wäre für den Browser eine andere Seite mit eigener Anmeldung.
- Tailscale muss an sein.
- Der Text steht kurz in der URL und kann deshalb im Browserverlauf und in Server-Protokollen stehen.
- Ohne Anmeldung zeigt Kairo zuerst den Login; danach steht der Text wieder im Feld.

**Auf dem iPhone noch nicht geprüft:**

- [ ] Öffnet der Kurzbefehl Safari oder die App vom Home-Bildschirm?
- [ ] Wie oft ist eine Anmeldung nötig?
- [ ] Reicht ein Tipp zum Speichern?
- [ ] Steht der Text noch da, wenn iOS den Tab im Hintergrund verworfen und neu geladen hat?
- [ ] Kommt `A & B #1 +2 über` vollständig an? Falls „URL codieren“ `&`, `#` oder `+` stehen lässt, ist diese Anleitung zu korrigieren.

## Erinnerungen (ntfy)

Auf dem Pi läuft ein eigener ntfy-Server, nur über Tailscale erreichbar.
Ersetze die Platzhalter durch deine eigenen Werte: `<ntfy-port>` ist ein freier
Port auf dem Pi (z. B. `8082`), `<https-port>` der Port im Tailnet (z. B. `9082`),
`<topic>` ein langer Zufallsname (z. B. `kairo-$(openssl rand -hex 12)`).
Das Topic ist der einzige Schutz innerhalb des Tailnets, also nicht `kairo` nehmen.

**1. ntfy installieren** (offizielles apt-Repo, auch für armhf):

```sh
sudo mkdir -p /etc/apt/keyrings
sudo curl -fsSL -o /etc/apt/keyrings/ntfy.gpg https://archive.ntfy.sh/apt/keyring.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/ntfy.gpg] https://archive.ntfy.sh/apt stable main" \
  | sudo tee /etc/apt/sources.list.d/ntfy.list
sudo apt update && sudo apt install ntfy
```

**2. `/etc/ntfy/server.yml`:**

```yaml
base-url: "https://<pi-name>.<tailnet>:<https-port>"
listen-http: "127.0.0.1:<ntfy-port>"
behind-proxy: true
# iOS: Sofort-Push bei gesperrtem iPhone. ntfy.sh bekommt nur die Nachrichten-ID
# und einen Hash des Topics und weckt die App über APNs; den Text holt sie vom Pi.
upstream-base-url: "https://ntfy.sh"
cache-file: "/var/cache/ntfy/cache.db"
cache-duration: "24h"
```

```sh
sudo mkdir -p /var/cache/ntfy && sudo chown ntfy:ntfy /var/cache/ntfy
sudo systemctl enable --now ntfy
```

**3. Im Tailnet bereitstellen:**

```sh
sudo tailscale serve --bg --https=<https-port> http://127.0.0.1:<ntfy-port>
curl https://<pi-name>.<tailnet>:<https-port>/v1/health   # {"healthy":true}
```

**4. Kairo anbinden:**

```sh
sudo systemctl edit kairo   # Override, dann:
[Service]
Environment=KAIRO_NTFY_URL=http://127.0.0.1:<ntfy-port>
Environment=KAIRO_NTFY_TOPIC=<topic>
sudo systemctl restart kairo
```

**5. Handy:** ntfy-App installieren, Tailscale an, als Server
`https://<pi-name>.<tailnet>:<https-port>` eintragen und `<topic>` abonnieren. Die URL muss
exakt `base-url` entsprechen, sonst kommt auf iOS kein Push an. Test:

```sh
curl -H "Title: Kairo" -d "Test" https://<pi-name>.<tailnet>:<https-port>/<topic>
```

Das Icon der Benachrichtigung ist immer das der ntfy-App.

Sind `KAIRO_NTFY_URL` und `KAIRO_NTFY_TOPIC` leer, ist die Erinnerung aus.
Die Benachrichtigung kommt als ntfy-Post mit dem Titel als `Title` und dem
Text „Start um HH:MM“ (ggf. plus Ort).

## Fehlersuche

```sh
ssh <benutzer>@<pi-host>
systemctl status kairo
journalctl -u kairo -n 50
curl http://127.0.0.1:8742/api/health
tailscale status && tailscale serve status
```

- Login springt zurück auf `/login`: `KAIRO_COOKIE_SECURE=true` ohne HTTPS.
  Die Variable entfernen.
- Seite lädt nicht: Tailscale am Gerät an und im selben Tailnet?

## Dashboard

Die Link-Seite (Kairo, Smart Home, Status) läuft nicht auf dem Pi,
sondern als lokale HTML-Datei. Auf dem Pi ist dafür kein Port offen.
