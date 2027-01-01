# Technical Architecture

## Architektur

``` text
                       ┌──────────────────┐
                       │      SQLite      │
                       │   local source   │
                       │      of truth    │
                       └────────┬─────────┘
                                │
                         ┌──────▼──────┐
                         │ Go Backend  │
                         │             │
                         │ REST API    │
                         │ WebSocket   │
                         │ Business    │
                         │ Logic       │
                         └───┬─────┬───┘
                             │     │
             HTTP + WebSocket│     │HTTP + WebSocket
                             │     │
                  ┌──────────▼─┐ ┌─▼──────────────┐
                  │   WebUI    │ │ VSCodium       │
                  │ Vue/TS     │ │ Extension      │
                  └────────────┘ └────────────────┘
```

Beide Clients nutzen HTTP (REST) für Lesen und Ändern und WebSocket, um
Änderungen in Echtzeit zu empfangen.

Ausnahme sind Notizen: Markdown-Dateien, PDFs und Bilder liegen im
Notizordner auf der Platte, nicht in SQLite (siehe Notizen).

------------------------------------------------------------------------

# Backend: Go

Das Backend soll in **Go** implementiert werden.

Warum Go:

-   kompiliertes einzelnes Binary
-   sehr geringer Ressourcenverbrauch
-   schnell
-   gute Nebenläufigkeit
-   ideal für einen lokalen Dienst
-   einfache Verteilung
-   keine Node-Runtime notwendig
-   WebSocket und HTTP gut geeignet

Das Backend soll als lokaler Prozess laufen.

Beispiel:

``` text
~/code/personal/server/Kairo
├── README.md
├── AGENTS.md
├── docs/          00_VISION.md … 07_UX_REVIEW.md
├── backend/       Go
├── frontend/      Vue 3 + TypeScript + Vite
├── extension/     VSCodium-Extension
└── tools/menubar/ SwiftBar-Plugin
```

Die Produktdaten (SQLite-Datei) liegen nicht im Repository, sondern im
Benutzerverzeichnis, z. B. `~/.local/share/kairo/kairo.db`. Der Pfad ist
konfigurierbar.

------------------------------------------------------------------------

# Go-Aufbau

``` text
backend/
├── cmd/
│   └── server/
│       └── main.go
│
├── internal/
│   ├── api/         HTTP-Handler und DTOs
│   ├── domain/
│   ├── service/
│   ├── repository/  SQLite
│   ├── realtime/    WebSocket-Hub
│   ├── notes/       Notizordner (Dateien, kein SQLite)
│   ├── ics/         ICS-Import
│   ├── autostart/   kairo install/uninstall
│   ├── config/
│   └── web/         eingebettete WebUI (dist/)
│
├── migrations/
└── go.mod
```

------------------------------------------------------------------------

# Layer

## domain

Reine Geschäftsobjekte.

Beispielsweise:

``` go
type Task struct {
    ID               string
    Title            string
    Description      string
    Status           TaskStatus
    Priority         TaskPriority
    EstimatedMinutes int
    PlannedDate      *string     // lokaler Tag, YYYY-MM-DD
    PlannedStartAt   *time.Time  // UTC
    ProjectID        *string
}
```

Keine HTTP-Logik im Domain-Modell.

------------------------------------------------------------------------

## repository

Datenbankzugriff.

Beispielsweise:

``` text
TaskRepository
ProjectRepository
HabitRepository
CalendarRepository
TimeEntryRepository
```

------------------------------------------------------------------------

## service

Geschäftslogik.

Beispielsweise:

``` text
TaskService
HabitService
CalendarService
PlanningService
TimeTrackingService
ProjectService
```

Hier liegen Regeln wie:

-   Task starten
-   Task abschließen
-   Habit abschließen
-   Zeit berechnen
-   Today View zusammenstellen

------------------------------------------------------------------------

## api

HTTP Handler und DTOs.

REST-Endpunkte (vollständig; Quelle der Wahrheit sind die `register`-Methoden
in `backend/internal/api/*.go` und `router.go`). Zeitpunkte sind RFC 3339,
Tage `YYYY-MM-DD`. `DELETE` auf Tasks, Habits und Termine verschiebt in den
Papierkorb, `?permanent=true` löscht endgültig.

``` text
GET    /api/health                    Version, ohne Anmeldung
GET    /ws                            Echtzeit-Ereignisse (siehe WebSocket)

POST   /api/auth/register             /api/auth/*: nur im Login-Modus (Host ≠ 127.0.0.1)
POST   /api/auth/login
POST   /api/auth/logout
GET    /api/auth/me
GET    /api/auth/setup-required

GET    /api/tasks                     ?status= ?project_id= ?planned_date=
POST   /api/tasks
GET    /api/tasks/:id
PATCH  /api/tasks/:id
DELETE /api/tasks/:id                 ?permanent=true
POST   /api/tasks/:id/restore
POST   /api/tasks/:id/repetitions     Wiederholungen in 1/3/7/14 Tagen, liefert die neuen
POST   /api/tasks/:id/start           Timer starten (stoppt einen laufenden)
POST   /api/tasks/:id/pause
POST   /api/tasks/:id/complete

GET    /api/projects
POST   /api/projects                  local_path, github_repo optional
GET    /api/projects/stats            Minuten je Projekt: diese Woche, gesamt, letzte Aktivität
GET    /api/projects/:id
PATCH  /api/projects/:id              "" bei local_path/github_repo entfernt die Verknüpfung
DELETE /api/projects/:id
GET    /api/projects/:id/github/issues   aus github_repo, sonst git remote von local_path

POST   /api/study/plan                Lernplan neu verteilen (from, start, minutes_per_day, topic_minutes)
GET    /api/study/:project            Lernseite eines Moduls: Themen, übrige Dateien, Lernkarten-Fach
PUT    /api/study/:project/topics     {paths, weight} 0 weglassen, 1 aufnehmen
POST   /api/study/topics/:id/generate Überblick und Quiz per Claude (nur mit API-Key, zählt aufs Tagesbudget)
POST   /api/study/topics/:id/check    {question, answer} Claude bewertet eine eingetippte Lösung: {right, feedback}
POST   /api/study/topics/:id/result   {right, total} neuer Lernstand
PUT    /api/study/topics/:id/requires {requires: [id]} Voraussetzungen ersetzen, Kreise werden abgelehnt
POST   /api/study/:project/suggest    Claude schlägt den Skill-Tree vor (nur Namen und Zusammenfassungen)

GET    /api/habits
POST   /api/habits
GET    /api/habits/due                ?from= ?to= (Tage)
GET    /api/habits/:id
PATCH  /api/habits/:id
DELETE /api/habits/:id                ?permanent=true
POST   /api/habits/:id/restore
GET    /api/habits/:id/completions    ?from= ?to= (Tage)
POST   /api/habits/:id/completions
DELETE /api/habits/:id/completions/:date

GET    /api/calendar/events           ?from= ?to= (nur zusammen; Serien einmal)
POST   /api/calendar/events
GET    /api/calendar/events/:id
PATCH  /api/calendar/events/:id
DELETE /api/calendar/events/:id       ?permanent=true
POST   /api/calendar/events/:id/restore
GET    /api/calendar/occurrences      ?from= ?to= (Pflicht; Serien aufgelöst)
POST   /api/calendar/import           ICS-Datei

GET    /api/time-entries              ?task_id= ?project_id= ?from= ?to= ?running=true|false
POST   /api/time-entries              nachtragen
PATCH  /api/time-entries/:id
DELETE /api/time-entries/:id

GET    /api/resources                 ?task_id= ?project_id= ?type=FILE|FOLDER|URL
POST   /api/resources                 type optional (sonst: Endung = Datei, ohne = Ordner)
DELETE /api/resources/:id

GET    /api/today                     ?date= (Standard heute)
GET    /api/review                    ?from= ?to= (Tage, Standard letzte 7)
GET    /api/trash

GET    /api/github/issues             offene Issues, an denen man beteiligt ist
POST   /api/github/issues/import      Issue als Task anlegen

GET    /api/notes                     Dateibaum
GET    /api/notes/:path               JSON {path, content, mtime}
POST   /api/notes/:path               neue Notiz ({"dir": true}: Ordner)
PUT    /api/notes/:path               speichern, Body {content, mtime, force}
PATCH  /api/notes/:path               umbenennen/verschieben
DELETE /api/notes/:path               nach .trash/
GET    /api/files/:path               Rohbytes: PDF, Bild, Code oder Zeichnung (.excalidraw)
POST   /api/files/:path               hochladen
PUT    /api/files/:path               ersetzen, ?mtime= (Version beim Laden) ?force=1

GET    /api/settings
PUT    /api/settings
POST   /api/restart
GET    /api/prefs                     Einstellungen der Oberfläche (JSON-Objekt, {} ohne Eintrag)
PUT    /api/prefs                     ersetzt das Objekt, höchstens 16 KB
```

`notes` und `files` sind zwei Formate für denselben Ordner, kein Duplikat:
`notes` liefert Text als JSON mit `mtime` und erkennt gleichzeitiges
Bearbeiten (`409`, außer mit `force`), `files` liefert und nimmt Rohbytes
für alles, was kein Text ist.

Fehler kommen immer als `{"error": "…"}`: `400` ungültige Eingabe, `401`
ohne gültiges Token oder Sitzung, `403` fremder Host oder Origin, `404`
nicht gefunden, `409` Konflikt (Timer läuft schon, Datei geändert, Name
vergeben), `503` Dienst nicht verfügbar (z. B. GitHub ohne Token), `500`
interner Fehler (Details nur im Log). Anlegen per `POST` antwortet mit `201`.

------------------------------------------------------------------------

# WebSocket

WebSocket Events:

``` text
TASK_CREATED
TASK_UPDATED
TASK_DELETED
TASK_STARTED
TASK_PAUSED
TASK_COMPLETED

TIMER_STARTED
TIMER_STOPPED

PROJECT_CREATED
PROJECT_UPDATED
PROJECT_DELETED

HABIT_COMPLETED

CALENDAR_EVENT_CREATED
CALENDAR_EVENT_UPDATED
CALENDAR_EVENT_DELETED
```

Die WebUI und Extension können dadurch sofort reagieren.

Zusätzlich gibt es `HABIT_CREATED`, `HABIT_UPDATED`, `HABIT_DELETED` und
`HABIT_UNCOMPLETED`, damit auch Habit-Änderungen ankommen.

## Verbindung

`GET /ws` (WebSocket-Upgrade). Origin oder Token wie bei ändernden
Requests, sonst 403 oder 401. Der Server sendet pro Ereignis eine
Textnachricht:

``` json
{"type": "TIMER_STARTED", "id": "<Zeiteintrag>", "task_id": "<Task>"}
```

`id` ist das betroffene Objekt (bei Timer-Ereignissen der Zeiteintrag),
`task_id` kommt nur bei Timer-Ereignissen. Ereignisse tragen nur IDs; der
Client liest den neuen Stand per REST nach (z. B. `GET /api/today`).

-   Ereignisse entstehen im Service, erst nach erfolgreichem Speichern.
-   Ein Start, der eine andere Task pausiert, sendet `TIMER_STOPPED` und
    `TASK_PAUSED` für die alte, dann `TASK_STARTED` und `TIMER_STARTED`
    für die neue Task. Ein wirkungsloser Start (Timer läuft schon) und
    abgelehnte Aktionen senden nichts.
-   Verlässt eine Task per `PATCH` den Status `IN_PROGRESS`, kommen
    `TIMER_STOPPED` und `TASK_UPDATED`.
-   `TASK_DELETED` kann einen laufenden Timer mit löschen, ohne
    `TIMER_STOPPED`. Clients prüfen den Timer dann neu.
-   Die `*_DELETED`-Ereignisse von Tasks, Terminen und Habits melden auch
    das Verschieben in den Papierkorb; `restore` sendet `TASK_CREATED`,
    `CALENDAR_EVENT_CREATED` bzw. `HABIT_CREATED`.
-   Es gibt keinen Verlauf. Nach einem Verbindungsabbruch liest der
    Client beim Wiederverbinden den Stand neu. Ein zu langsamer Client
    (64 Nachrichten Rückstand) wird getrennt.
-   Clients senden nichts. Der Server pingt alle 30 s.

------------------------------------------------------------------------

# Datenmodell

## Project

``` text
projects
---------
id
name
description
local_path
status
color
created_at
updated_at
```

`local_path` muss ein absoluter Pfad (oder mit `~` beginnend) sein; das
Backend prüft nur diese Form, nicht ob der Ordner existiert (er liegt
auf dem Client, der Server läuft z. B. auf dem Pi). Gespeichert wird die Eingabe (die Extension löst `~` selbst
auf). `color` ist ein Name aus der Palette `violet`, `blue`, `orange`,
`aqua`, `pink`, `yellow`, `green`, `red`; ein neues Projekt ohne Angabe
bekommt die am wenigsten benutzte Farbe.

Uni-Module (`kind = MODULE`) haben dazu `exam_date`, `study_priority`,
`study_mode` und `notes_folder`. Ihre Lernthemen stehen in
`study_topics`: je Datei (.md, .pdf) Gewicht, Überblick und Quiz (JSON)
und der Lernstand (SM-2). Kairo legt keine Lernaufgaben und keinen Plan an;
Lernzeiten trägt der Nutzer selbst in den Kalender ein.
**Lernplan:** Lernblöcke sind gewöhnliche Termine mit `external_uid` `lernplan:…`, also
mit Erinnerung und von Hand verschiebbar. „Neu verteilen“ ersetzt alle künftigen Blöcke:
offene Themen (noch kein Quiz bestanden) der aktiven Module, höchstens das Tagespensum,
nichts am oder nach dem Prüfungstag, freie Tage davor zur Wiederholung. Ab einem
zweiten Datum dürfen Beginn und Pensum anders sein; andere Termine (auch Serien)
werden umgangen. Nach einem
bestandenen Quiz (und beim Aufnehmen oder Weglassen eines Themas) werden die offenen
Themen auf die bestehenden Blöcke neu verteilt, die Zeiten bleiben.

„Weiterlernen“ führt zum nächsten Thema: fällige Wiederholungen (älteste
zuerst), dann neuer Stoff in Reihenfolge. Quizfragen kommen gemischt, die Antworten
erst auf Knopfdruck. Falsche Fragen kommen in derselben Runde wieder,
gewertet wird die erste Antwort. Ein angefangenes Quiz liegt im Browser
(`localStorage`), nicht auf dem Server. Der Überblick steht neben der Datei
(`/notes?open=…&quiz=1`), das Quiz läuft auf einer eigenen Seite (`/study?module=…&quiz=<Thema>`).
Die Startseite zeigt das nächste Thema: aus dem Modul mit dem nächsten Lernblock von heute, sonst
aus dem mit der nächsten Prüfung. Die „Kurze Runde“ (`/study?module=…&round=1`) fragt fünf gespeicherte
Ankreuzfragen aus schon abgefragten Themen ab; sie braucht kein Claude und ändert den Lernstand nicht.
Ihre erste Frage steht schon auf der Startseite: Die Antwort startet die Runde (Zwischenstand in `history.state`).
Ein langes Quiz läuft in Etappen von etwa fünf Fragen. Am Ende stehen die Lernstufe, die neu
offenen Themen und eine Frage aus dem nächsten Thema, falls dessen Quiz schon erstellt ist.
`study_priority` wird zurzeit nicht ausgewertet.

**Aufgaben:** Fragen ohne falsche Antworten (`wrong` leer) sind Aufgaben mit eingetippter
Lösung. Claude vergleicht sie mit der Musterlösung, das Urteil lässt sich ändern; ohne
Claude bewertet man selbst. Liegen Altklausuren im Ordner des Moduls (Datei- oder
Ordnername enthält „Klausur“, „Prüfung“, „exam“), liest Claude bis zu vier davon einmal
und fasst Stil und Aufgabentypen je Thema in `study_exams` zusammen. Neu gelesen wird
nur, wenn sich die Dateien ändern.

**Skill-Tree:** `study_prereqs` hält die Voraussetzungen, `mastered_on` das erste
bestandene Quiz (ab 60 %, wird nie zurückgenommen). Die Sperre ist weich: Ein
Thema mit offenen Voraussetzungen zeigt ein Schloss mit der fehlenden, lässt sich aber öffnen; „Weiterlernen“
zieht freie Themen vor. Zustand und Anordnung berechnet `frontend/src/lib/study.ts`,
gezeichnet wird in `StudyTree.vue` ohne Library. Themen ohne jede Verbindung stehen
als Raster unter dem Baum. Die vier Striche je Karte sind die Stufe (`topicStage`): angefangen,
bestanden, sitzt (7 Tage Abstand), sitzt sicher (30 Tage), wie bei den Lernkarten.

Das Lernkarten-Fach eines Moduls ist `notes_folder`, wenn der Ordner ganz
oben liegt, sonst (`Uni/AlgoDat` oder kein Ordner) der Modulname. Steht dort eine Prüfung an und hat das Fach
kein eigenes Tageslimit, steigt die Zahl neuer Karten pro Tag so weit, dass
vor den Wiederholungstagen alle einmal dran waren.

Läge die nächste Wiederholung eines Themas oder einer Karte erst am
Prüfungstag oder danach, zeigt Kairo sie in den sieben Tagen davor, verteilt
nach ID bzw. Kartenschlüssel (`CardState.BeforeExam`). Bei Karten zählt dafür der Ordner der
Notiz, sonst das Fach. Gespeichert bleibt der Termin nach SM-2, darum
wirkt ein geändertes Prüfungsdatum sofort.

## Task

``` text
tasks
-----
id
project_id
parent_task_id
title
description
status
priority
estimated_minutes
due_at
planned_date
planned_start_at
created_at
updated_at
completed_at
```

## Habit

``` text
habits
------
id
name
description
frequency_type
frequency_config
target_value
unit
preferred_time
start_date
end_date
active
created_at
```

`frequency_config` kann zunächst als JSON gespeichert werden.

Aktuelles Format je `frequency_type` (Wochentage als `MO`..`SU`):

``` text
DAILY              {}
WEEKLY             {"weekday": "WE"}            (ohne Angabe: Wochentag von start_date)
SPECIFIC_WEEKDAYS  {"weekdays": ["MO", "TH"]}
TIMES_PER_WEEK     {"times": 3}                 (1 bis 7)
```

Später kann daraus bei Bedarf ein stärker typisiertes Modell entstehen.

------------------------------------------------------------------------

## HabitCompletion

``` text
habit_completions
-----------------
id
habit_id
date
value
completed_at
note
```

`(habit_id, date)` ist eindeutig (Unique-Index).

------------------------------------------------------------------------

## CalendarEvent

``` text
calendar_events
---------------
id
title
description
start_at
end_at
location
url
project_id
task_id
recurrence_rule
recurrence_exdates
external_uid
created_at
updated_at
```

`external_uid` ist die UID aus einem ICS-Import (eindeutig, sonst NULL). Ein
erneuter Import aktualisiert den Termin, statt ihn doppelt anzulegen.
`POST /api/calendar/import` nimmt den rohen `.ics`-Text (höchstens 5 MiB) und
antwortet mit `{created, updated, skipped, unsupported_rules, notes}`. Serien
importiert er nur mit den Regeln, die `recurrence_rule` kennt; alles andere
wird ein Einzeltermin mit Notiz. Fehlende Termine löscht er nicht.

------------------------------------------------------------------------

## Resource

``` text
resources
---------
id
task_id
project_id
type
target
label
created_at
```

`type` ist `FILE`, `FOLDER` oder `URL`. Beim Anlegen darf er fehlen: `http(s)://`
ist `URL`, ein vorhandenes Verzeichnis `FOLDER`, alles andere `FILE`. Genau eines von `task_id` und
`project_id` ist gesetzt (CHECK). Löscht man die Task oder das Projekt,
werden seine Ressourcen mit gelöscht (`ON DELETE CASCADE`).

------------------------------------------------------------------------

## TimeEntry

``` text
time_entries
------------
id
task_id
project_id
started_at
ended_at
source
```

Höchstens ein Eintrag mit `ended_at IS NULL` (partieller Unique-Index).

`source` ist `MANUAL`, `VSCODIUM` oder `AUTOMATIC`. Genau eines von
`task_id` und `project_id` ist gespeichert (CHECK): Ein Task-Eintrag
speichert kein Projekt, `project_id` in der API ist dann das Projekt der
Task zum Zeitpunkt der Abfrage. Löscht man Task oder Projekt, werden die
Einträge mit gelöscht (`ON DELETE CASCADE`). Zeitpunkte stehen in dieser
Tabelle mit fester Breite (`YYYY-MM-DDTHH:MM:SS.mmmZ`), damit Textvergleich
und Zeitreihenfolge übereinstimmen.

Start, Pause und Abschluss laufen in einer Transaktion (Task-Status und
Zeiteintrag ändern sich gemeinsam). Die Datenbank öffnet Transaktionen mit
`_txlock=immediate`, damit sich gleichzeitige Timer-Wechsel
hintereinander einreihen.

API:

``` text
GET  /api/time-entries   ?task_id= ?project_id= ?from= ?to= ?running=true
POST /api/time-entries   {task_id|project_id, started_at, ended_at, source?}
POST /api/tasks/:id/start     {source?}   (Body optional)
POST /api/tasks/:id/pause
POST /api/tasks/:id/complete
```

`from` ist inklusive, `to` exklusiv, beide gelten für `started_at`
(RFC 3339, ein `+` im Offset als `%2B` kodieren). `?running=true` liefert
den laufenden Timer. Start, Pause und Abschluss antworten mit
`{"task": …, "time_entry": … | null}`.

------------------------------------------------------------------------

# Notizen

Paket `notes`. Die Dateien im Notizordner sind die Quelle; SQLite kennt
sie nicht.

-   Zugriff über `os.Root`: Pfade mit `..` und Symlinks, die aus dem
    Notizordner hinauszeigen, lehnt schon das Betriebssystem ab.
    Versteckte Pfade und andere Dateitypen als `.md`, PDF und Bilder
    (png, jpg, gif, webp) sind ungültig.
-   Version ist die mtime in Nanosekunden als String. `PUT` schickt die
    beim Laden erhaltene Version mit; passt sie nicht mehr, antwortet das
    Backend mit `409`, außer mit `force`. Geschrieben wird über eine
    temporäre Datei und Rename.
-   Löschen verschiebt nach `.trash/` im Notizordner, nicht in den
    Papierkorb von Kairo.
-   Notizen erzeugen keine WebSocket-Ereignisse. Die WebUI fragt alle
    5 Sekunden und beim Fokus nach dem Baum und der offenen Notiz.

------------------------------------------------------------------------

# Papierkorb

Tasks, Termine und Habits werden beim Löschen nur markiert
(`deleted_at`, Migration 0009; `NULL` = aktiv). Projekte, Zeiteinträge
und Ressourcen werden weiterhin hart gelöscht.

-   `DELETE /api/tasks|calendar/events|habits/:id` antwortet `204` und
    setzt `deleted_at`. Bei einer Task tragen auch ihre Teilaufgaben
    denselben Zeitstempel. Läuft ein Timer auf der Task oder einer
    Teilaufgabe, kommt `409` („erst pausieren“).
-   `?permanent=true` löscht endgültig, auch aus dem Papierkorb. Eine
    Task mit Zeiteinträgen bleibt `409` („stattdessen abbrechen“), weil
    `ON DELETE CASCADE` die Zeit sonst mitlöschen würde.
-   `POST …/:id/restore` antwortet `200` mit dem Objekt und ist
    idempotent. Eine Task holt die mit ihr gelöschten Teilaufgaben
    (gleicher `deleted_at`) zurück, früher einzeln gelöschte nicht.
-   `GET /api/trash` liefert `{tasks, events, habits}`, jeweils neueste
    zuerst, mit `deleted_at`. Zusammen mit der Elterntask gelöschte
    Teilaufgaben stehen nicht einzeln darin.
-   Alle Lese-Abfragen blenden Papierkorb-Zeilen aus (Listen, `GET` →
    `404`, `/api/today`, Occurrences, Habit-Fälligkeit, Rückblick);
    `PATCH`, `start`, `pause` und `complete` auf ihnen sind `404`. Die
    Zeit auf Papierkorb-Tasks zählt in den Summen weiter, und Termine
    behalten ihren `task_id` (erst das endgültige Löschen löst ihn).
-   Der ICS-Import belebt Termine im Papierkorb nicht wieder und legt
    sie nicht doppelt an (`skipped`, Notiz „im Papierkorb“).

------------------------------------------------------------------------

# Zeit und Zeitzonen

-   Zeitpunkte (`*_at`) werden in UTC im Format RFC 3339 gespeichert.
-   Tage (`planned_date`, `start_date`, `end_date`,
    `habit_completions.date`) werden als lokales Datum `YYYY-MM-DD`
    gespeichert.
-   Uhrzeiten ohne Datum (`preferred_time`) werden als lokale Zeit
    `HH:MM` gespeichert.
-   Die Zeitzone (IANA, z. B. `Europe/Berlin`) steht in der
    Konfiguration. Standard ist die Systemzeitzone.
-   Die Today View und `GET /api/today?date=…` rechnen in dieser
    Zeitzone.

## GET /api/today

`?date=YYYY-MM-DD`, Standard ist heute in der konfigurierten Zeitzone.
Die Antwort ist nur lesend und enthält:

``` text
date, timezone, day_start, day_end   Tag [day_start, day_end) in UTC
                                     (an Zeitumstellungen 23 oder 25 h)
events               Termine, die den Tag berühren, nach Beginn sortiert.
                     Wie GET /api/calendar/events plus occurrence_start
                     und occurrence_end (der konkrete Termin; bei Serien
                     gehören start_at/end_at zur ersten Wiederholung)
tasks                für den Tag geplante Tasks ohne CANCELLED; zuerst mit
                     planned_start_at nach Uhrzeit, dann ohne Uhrzeit
active_tasks         IN_PROGRESS-Tasks, die nicht für den Tag geplant sind
habits               fällige Habits (Habit-Felder plus done und
                     week_progress bei TIMES_PER_WEEK)
running_time_entry   laufender Timer oder null (unabhängig vom Tag)
planned_minutes      Summe estimated_minutes von tasks
calendar_minutes     belegte Zeit der Termine im Tag; Überlappungen zählen
                     einmal, Termine über Mitternacht anteilig
tracked_minutes      erfasste Zeit der Einträge, die an dem Tag gestartet
                     sind; ein laufender Timer zählt bis jetzt
work_minutes         Länge des Arbeitsfensters an dem Tag
free_minutes         Rest des Arbeitsfensters (heute ab jetzt, sonst ganz)
                     minus Termine darin minus offene geplante Tasks
                     (ohne Schätzung 30 Min), mindestens 0
overplanned_minutes  der negative Rest davon (sonst 0)
unestimated_tasks    Anzahl der Tasks ohne Schätzung in free_minutes
```

## GET /api/calendar/occurrences

`?from=…&to=…` (beide Pflicht, RFC 3339, ein `+` im Offset als `%2B`).
Liefert die konkreten Termine, die das Fenster berühren, nach Beginn
sortiert, Serien aufgelöst. Format wie `events` in `GET /api/today`
(Termin plus `occurrence_start` und `occurrence_end`). Die Kalenderansicht
der WebUI liest damit Wochen und Monate in einem Aufruf.

## Arbeitszeitfenster

Ein festes Fenster pro Tag, gleich für alle Wochentage. Es kommt aus der
Konfiguration: `KAIRO_WORK_START` und `KAIRO_WORK_END` (`HH:MM`, Ortszeit
der konfigurierten Zeitzone, Standard `09:00` bis `17:00`; Ende muss nach
dem Start liegen). An Zeitumstellungen ist das Fenster entsprechend
länger oder kürzer.

Termine zählen nur mit dem Anteil im Fenster. Geplante Tasks zählen mit
ihrer vollen Schätzung, auch wenn ihre Uhrzeit außerhalb des Fensters
liegt, und überlappen sich nicht mit Terminen: Die Rechnung ist eine
Summe, keine Slot-Suche. Pro Wochentag abweichende Zeiten und eine
Vorschlagslogik für freie Slots gibt es nicht; das kommt erst, wenn es
gebraucht wird.

------------------------------------------------------------------------

# SQLite

SQLite ist die primäre Datenbank im MVP.

Vorteile:

-   lokal
-   eine Datei
-   keine externe Datenbank notwendig
-   einfaches Backup
-   schnell genug für eine persönliche Anwendung
-   ohne cgo dank `modernc.org/sqlite`

WAL-Modus, `busy_timeout` und Fremdschlüssel sind eingeschaltet
(`backend/internal/repository/sqlite.go`).

Die Datenbankdatei soll nicht im Frontend liegen.

------------------------------------------------------------------------

# API-Prinzip

Das Backend ist die zentrale Source of Truth.

Nicht:

``` text
WebUI speichert eigene Daten
Extension speichert eigene Daten
```

Sondern:

``` text
WebUI ─┐
       ├──> Go Backend ───> SQLite
Extension ─┘
```

------------------------------------------------------------------------

# VSCodium

Die Extension darf direkt mit dem lokalen Dateisystem arbeiten, wenn
dies für ihre Aufgabe notwendig ist.

Sie soll aber die Produktdaten nicht selbst dauerhaft verwalten.

Produktdaten gehören ins Backend.

------------------------------------------------------------------------

# Lokale Sicherheit

Das Backend soll standardmäßig nur auf localhost lauschen.

Beispielsweise:

``` text
127.0.0.1:<port>
```

Keine öffentliche Bind-Adresse im MVP.

Ein localhost-Bind allein reicht nicht, weil Webseiten im Browser
ebenfalls 127.0.0.1 ansprechen können. Deshalb:

-   Der `Host`-Header muss `127.0.0.1:<port>` oder `localhost:<port>`
    sein (Schutz gegen DNS-Rebinding).
-   Ändernde Requests und WebSocket-Verbindungen werden nur akzeptiert,
    wenn `Origin` der eigene Origin ist.
-   Die Extension authentifiziert sich zusätzlich mit einem lokalen
    Token (`Authorization: Bearer …`). Das Token wird beim ersten Start
    in `~/.config/kairo/token` mit Dateirechten `0600` erzeugt.

Auf einem Server (Raspberry Pi, siehe `docs/PI_DEPLOYMENT.md`) lauscht
Kairo nur auf 127.0.0.1, Tailscale stellt es per HTTPS im Tailnet bereit.
Login ist dort mit `KAIRO_AUTH=true` an; bei jedem Bind außer 127.0.0.1
gilt er automatisch:

-   Der Host-Check entfällt; stattdessen braucht jede `/api`-
    und `/ws`-Anfrage ein Session-Cookie (`HttpOnly`, `SameSite=Lax`)
    oder den API-Token. Schreibende Anfragen und WebSockets mit Cookie
    brauchen zusätzlich einen `Origin`, der genau zum `Host` passt.
    SameSite ignoriert den Port, sonst könnte ein anderer Dienst auf
    derselben IP (z. B. `:8080`) Anfragen mit dem Cookie auslösen. Offen bleiben nur `/api/health` und die
    Auth-Endpunkte.
-   `/api/auth/register` legt nur das erste Konto an, danach `403`.
-   `KAIRO_AUTH=true` erzwingt Login auch beim Bind an 127.0.0.1, z. B.
    hinter Tailscale oder einem Port-Forward, der fremde Anfragen als localhost
    durchreicht.

------------------------------------------------------------------------

# Betrieb

-   Plattformen: macOS, Linux und Windows (Releases je für amd64 und
    arm64). Die CI testet das Backend auf allen dreien.
-   Autostart: `kairo install` startet das Backend sofort und bei jedem
    Login, `kairo uninstall` entfernt das wieder (Paket `autostart`).
    Es startet genau das Binary, von dem aus installiert wurde, mit den
    dabei gesetzten `KAIRO_*`-Variablen. Ein Binary von `go run` wird
    abgelehnt. Nach einem Update das Binary ersetzen und `kairo install`
    erneut ausführen.
    -   macOS: LaunchAgent `app.kairo.backend` mit `KeepAlive`, Log
        `~/Library/Logs/kairo.log`.
    -   Linux: systemd-User-Unit `kairo.service` mit `Restart=always`,
        Log über `journalctl --user -u kairo`.
    -   Windows: `Kairo.vbs` im Autostart-Ordner des Nutzers; `wscript`
        startet das Backend ohne Fenster, Log
        `%LOCALAPPDATA%\kairo\kairo.log`. `kairo uninstall` löscht nur das
        Skript, ein laufendes Backend läuft bis zum Abmelden weiter.
-   Neustart aus der WebUI: unter macOS und Linux ersetzt `exec` den
    Prozess (gleiche PID), unter Windows startet ein neuer Prozess und
    der alte endet.
-   Sprache der WebUI: Deutsch ist die Quelle, `frontend/src/lib/en.ts`
    die englische Übersetzung (Schlüssel = deutscher Text). Die Wahl
    steht im Browser (`localStorage`), nicht im Backend; ohne Wahl gilt
    die Browsersprache. Backend-Fehlermeldungen und Extension bleiben
    deutsch.
-   Läuft das Backend nicht, zeigt die Extension „Backend offline“ und
    versucht regelmäßig, sich neu zu verbinden.
-   WebUI: Das Go-Binary liefert die gebaute WebUI selbst aus (`embed`),
    erreichbar unter `http://127.0.0.1:<port>/`.
-   Entwicklung: Der Vite-Dev-Server leitet `/api` und `/ws` an das
    Backend weiter. Dadurch ist kein CORS nötig.

------------------------------------------------------------------------

# Konfigurierbarkeit

Port, Datenbankpfad, Zeitzone, Arbeitszeitfenster und ggf. Log-Level
sollen über Konfiguration steuerbar sein.

Notizordner, Arbeitszeitfenster und Zeitzone stellt man in der WebUI
unter Einstellungen ein:

-   Die Werte stehen in `~/.config/kairo/config.json` (neben dem Token,
    Pfad über `KAIRO_CONFIG_PATH` änderbar). `config.Load` liest erst die
    Datei, dann die Umgebung; eine gesetzte `KAIRO_*`-Variable hat
    Vorrang, und die WebUI sperrt das Feld dann.
-   `GET`/`PUT /api/settings` liest und schreibt die Datei. Vor dem
    Schreiben prüft das Backend die Werte wie beim Start und beim
    Notizordner zusätzlich, dass er existiert und beschreibbar ist.
-   Port, Datenbankpfad, Token und Log-Level bleiben nur per Umgebung
    einstellbar; falsch gesetzt sperren sie WebUI und Extension aus.
-   Geänderte Werte gelten nach einem Neustart. `POST /api/restart`
    fährt den Server sauber herunter und startet dasselbe Binary neu
    (siehe Betrieb).
-   Der Standard-Notizordner ist `~/Kairo`.
-   Sprache, Theme, Startseite und Kalenderansicht sind keine
    Server-Einstellungen, gelten aber auf allen Geräten: Die WebUI legt
    sie als JSON-Objekt unter `/api/prefs` ab (Tabelle `ui_prefs`), holt
    es beim Start und wenn die Seite wieder sichtbar wird, und hält eine
    Kopie in `localStorage` für den ersten Paint. Die Schlüssel kennt nur
    die WebUI.

------------------------------------------------------------------------

# Erweiterbarkeit

Repository und Domain bleiben sauber getrennt, damit ein Wechsel der
Speicherung nicht die Business-Logik berührt.

Ein Wechsel zu PostgreSQL ist trotzdem nicht geplant. Kairo ist ein
lokales Einzelnutzer-Programm; PostgreSQL würde einen laufenden Server,
Installation und eigene Backups verlangen und erst bei vielen Nutzern
oder vielen gleichzeitigen Schreibern etwas bringen. Sollte Kairo später
zwischen Geräten synchronisieren, wäre eher ein Sync-Ansatz auf
SQLite-Basis zu prüfen (z. B. Litestream oder cr-sqlite) als ein
zentraler Server.

------------------------------------------------------------------------

# Kalender-Synchronisation

Im MVP ist der interne Kalender die Source of Truth.

Externe Kalender können später über Adapter angebunden werden.

Beispielsweise:

``` text
CalendarProvider
├── LocalCalendar
├── GoogleCalendar
└── AppleCalendar
```

Aber diese Integrationen gehören NICHT in den ersten MVP.
