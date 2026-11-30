# AGENTS.md

Anweisungen für Coding-Agenten in diesem Repository.

## Vorgehen

1. Lies zuerst `docs/04_AGENT_HANDOFF.md`.
2. Lies danach `docs/00_VISION.md` bis `docs/03_AGENT_GUIDELINES.md`.
3. Halte dich an `docs/03_AGENT_GUIDELINES.md`.
4. Für UI-Arbeit: Farben, Abstände und Bausteine stehen als Referenz in `docs/design-system/` (`index.html` im Browser öffnen, Tokens in `tokens.css`).

## Design-Tokens (WebUI)

Quelle ist `frontend/src/design.css`; `frontend/test/designTokens.test.ts` bricht bei festen Werten ab.

- Schrift: nur `--font-ui` (Schibsted Grotesk) und `--font-mono`. `tabular-nums` nur an tickenden Uhren: in Schibsted Grotesk zieht es auch Punkt und Doppelpunkt auseinander. Größen `--fs-xs/s/m/base/l/xl/2xl` (11–28 px), `--fs-3xl` nur für große Ziffern.
- Radien: Kleines `--r-s`, Karten/Eingaben/Zeilen `--r-m`, Dialoge/Sheets `--r-l`, Pillen `--r-pill`, Kreise `50%`; 1–3 px nur für feine Markierungen.
- Farben nur über Tokens; Ausnahmen stehen mit Grund in `EXCEPTIONS` im Test. `--tx-muted` muss 4,5:1 erreichen (`test/contrast.test.ts`).
- Tempo: `--dur` (Hover, Kästchen), `--dur-page` (Seiten, Dialoge), `--dur-fold` (Klappen). Listen mit Wegklappen: `<TransitionGroup name="row">`.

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
- UI-Änderungen im Frontend ansehen, nicht nur bauen: `pnpm dev`, dann `pnpm shot --view week|work|day|month` (Kalender) bzw. `--route today|tasks|habits|projects|review|trash|notes|goals|journal|cards|settings` [--theme light] [--size 1280x800] [--time 10:30] [--click '<Selektor>'] in `frontend/` und das PNG in `frontend/.shots/` lesen (Mock-Daten, siehe `scripts/shot.mjs`).
