# AGENTS.md

Anweisungen für Coding-Agenten in diesem Repository.

## Vorgehen

Lies nur, was zur Aufgabe passt, in großen Dateien nur den betroffenen Abschnitt. Die „Harten Regeln“ unten gelten immer.

- **Oberfläche:** „Design-Tokens“ und „Design-Regeln“ unten. Quelle sind `frontend/src/design.css` und `frontend/src/components/`; `docs/design-system/` ist nicht maßgeblich.
- **Backend, API, Datenbank, Extension:** `docs/02_ARCHITECTURE.md` und `docs/03_AGENT_GUIDELINES.md`.
- **Neues Feature oder geändertes Verhalten:** `docs/00_VISION.md`, `docs/01_PRODUCT_REQUIREMENTS.md` und die Produktgrenzen in `docs/03_AGENT_GUIDELINES.md`.
- **Reihenfolge und Phasen:** `docs/04_AGENT_HANDOFF.md`, `docs/05_ROADMAP.md`.
- **Deployment:** `docs/PI_DEPLOYMENT.md`.

## Design-Tokens (WebUI)

Quelle ist `frontend/src/design.css`; `frontend/test/designTokens.test.ts` bricht bei festen Werten ab.

- Schrift: nur `--font-ui` (Schibsted Grotesk) und `--font-mono`. `tabular-nums` nur an tickenden Uhren: in Schibsted Grotesk zieht es auch Punkt und Doppelpunkt auseinander. Größen `--fs-xs/s/m/base/l/xl/2xl` (11–28 px), `--fs-3xl` nur für große Ziffern, `--fs-hero` für große Anzeigen wie auf der Startseite.
- Radien: Kleines `--r-s`, Karten/Eingaben/Zeilen `--r-m`, Dialoge/Sheets `--r-l`, Pillen `--r-pill`, Kreise `50%`; 1–3 px nur für feine Markierungen.
- Farben nur über Tokens; Ausnahmen stehen mit Grund in `EXCEPTIONS` im Test. `--tx-muted` muss 4,5:1 erreichen (`test/contrast.test.ts`).
- Tempo: `--dur` (Hover, Kästchen), `--dur-page` (Seiten, Dialoge), `--dur-fold` (Klappen). Listen mit Wegklappen: `<TransitionGroup name="row">`.

## Design-Regeln (WebUI)

Verbindlich für jede Änderung an der Oberfläche; die meisten prüft kein Test. Die VSCodium-Extension folgt dem Editor-Theme.

- **Ruhig und wie der Rest:** Vor Neuem die Nachbarseite ansehen und deren Aufbau und Muster übernehmen. Eine Stiländerung ändert weder Aufbau noch Funktionen.
- **Vorhandenes zuerst:** `PageHeader`, `SegTabs` bzw. `.seg` mit `.count` (Filter), `SearchField` (rechts neben den Filtern), `IconButton`, `DeleteButton`, `Skeleton` (Laden), `.empty-cta` (Leerzustand), `.menu-wrap`/`.menu` (Aufklappmenü), `.dialog`/`.sheet` mit `v-dialog` aus `lib/dialog`.
- **Seitenkopf:** Braucht eine neue Seite einen Kopf, dann `PageHeader`. Bestehende Seiten ohne Kopf bekommen keinen; der große Kopf der Startseite bleibt dort.
- **Farbe hat Bedeutung:** Akzent = jetzt/läuft/Fokus (`--a-now`, `--a-run`, `--a-focus`), Rot (`--a-red`) = überfällig und Fehler; beim Löschen nur im Aufklappmenü (`.menu-i.danger`), Lösch-Knöpfe bleiben neutral (`DeleteButton`). Sonst Graustufen, dazu Projektfarben `--p-*`. Achtung: `--a-blue` ist nicht der Akzent (in der Standardpalette fast weiß).
- **Abhaken:** Quadrat mit runden Ecken, nie ein Kreis; `.cb` wiederverwenden. Erledigte Aufgaben und Termine: durchgestrichen und `--tx-muted`, keine Opacity.
- **Tastenkürzel:** gedämpfter Text ohne Kasten (`<kbd class="key">`).
- **Bewegung:** kurz, nichts in Schleife außer Statusanzeigen und der Landschaft (`TodayScene`). `prefers-reduced-motion` regelt der globale Block in `design.css`.
- **Beide Bildschirme, beide Themes:** Alles geht am Desktop und am Handy (390 px), hell und dunkel. Neue kleine Knöpfe in die 44-px-Trefferliste im `pointer: coarse`-Block von `design.css` aufnehmen.

## Harte Regeln

- Das Backend MUSS in Go geschrieben sein.
- Backend + SQLite sind die Source of Truth.
- Schemaänderungen nur über Migrationen.
- Zeittracking nur mit echten Zeitstempeln.
- Arbeitspläne liegen in `docs/plans/` (per `.git/info/exclude` lokal ausgeschlossen) und werden nicht committet.
- Kein automatischer Timer, nur weil ein Workspace geöffnet wurde.
- Arbeite in kleinen vertikalen Schritten.
- Neue Texte in der WebUI auf Deutsch über `t('…')`/`$t('…')` und mit englischer Übersetzung in `frontend/src/lib/en.ts` (siehe `frontend/README.md`).
- Vor dem Abschluss `make check` ausführen (gofmt, vet, Tests, Typprüfung, Extension-Build); bei Änderungen an Abläufen in der WebUI auch `make e2e` (Playwright-Smoke-Tests).
- UI-Änderungen im Frontend ansehen, nicht nur bauen: `pnpm dev`, dann `pnpm shot --view week|work|day|month` (Kalender) bzw. `--route today|tasks|habits|projects|review|trash|notes|goals|journal|cards|settings` [--theme light] [--size 1280x800] [--time 10:30] [--click '<Selektor>'] in `frontend/` und das PNG in `frontend/.shots/` lesen (Mock-Daten, siehe `scripts/shot.mjs`). Prüfe dark und light sowie `--size 390x844`; eine andere Palette geht mit `--store kairo-palette=dragon`.
