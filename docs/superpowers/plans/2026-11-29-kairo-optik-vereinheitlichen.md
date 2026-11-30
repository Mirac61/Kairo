# Kairo-Optik vereinheitlichen – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jede Kairo-Seite nutzt dieselben Schrift-, Radius-, Farb- und Tempo-Tokens und bewegt sich einheitlich (Richtung „A · Aufgeräumt“).

**Architecture:** Kein neues Paket. Fehlende Tokens kommen in `frontend/src/design.css`. Ein Node-Test (`test/designTokens.test.ts`) scannt alle `.vue`/`.css` nach festen Werten und führt eine schrumpfende Liste noch offener Dateien (`PENDING`). Jede Bereichs-Aufgabe streicht ihre Dateien aus der Liste. Bewegung entsteht über CSS-Transitions und Vues `<Transition>`/`<TransitionGroup>`.

**Tech Stack:** Vue 3.5, Vite, reines CSS, Tests mit `node --test` (siehe `frontend/test/*.test.ts`), e2e über Playwright gegen das eingebettete Binary (`make e2e`).

**Spec:** `docs/superpowers/specs/2026-11-29-kairo-optik-vereinheitlichen-design.md`

## Global Constraints

- Keine neue Abhängigkeit. Paketmanager pnpm.
- Schriften: nur `Geist` (`--font-ui`) und `Geist Mono` (`--font-mono`). Instrument Serif und Cormorant Garamond werden entfernt.
- Größen-Tokens: `--fs-xs: 11px · --fs-s: 12px · --fs-m: 13px · --fs-base: 14px · --fs-l: 16px · --fs-xl: 20px · --fs-2xl: 28px`. Gewichte nur 400/500/600.
- Radien: `--r-s`, `--r-m`, `--r-l` (bleiben je Palette verschieden), neu `--r-pill: 999px`, `50%` für Kreise; 1–3 px nur für bewusst feine Markierungen.
- Tempo: `--dur` 130 ms (Hover, Fokus, Kästchen), `--dur-fold` 300 ms (Klappen, Zeile verschwindet), neu `--dur-page: 160ms` (Seitenwechsel, Dialog/Sheet). Nichts über ca. 300 ms, keine Endlos-Animation außer Status (Timer läuft, Jarvis hört zu).
- Farben in `features/`, `components/`, `views/`, `App.vue` nur über Tokens. Ausnahmen: Paletten-Vorschau-Felder, Projektfarben, Jarvis-Kugel.
- Nebentext erfüllt WCAG AA 4,5:1 in allen Paletten (`graphit` Standard, `slate2`, `neutral`, `carbonfox`, `dragon`) × `dark`/`light`.
- Nicht anfassen: `extension/`, Excalidraw, Abläufe/Funktionen, Navigation, ntfy, Texte für Überfälliges.
- Ausgangslage sind die unversionierten Änderungen auf `feat/nacht-verbesserungen`. Nicht verwerfen, nicht mitcommitten: nur eigene Dateien `git add`en. Liegt eine eigene Änderung in einer schon geänderten Datei (`design.css`, `notesView.css`, Notiz-Komponenten, `TasksView.vue`), vorher mit Mirac klären.
- Screenshots nach `CLAUDE.local.md`: höchstens 2 Runden je Ansicht, Zuschnitte statt ganzer Seiten, Layout zuerst numerisch prüfen.

## Review Focus

1. **Schnell abhaken und sofort Rückgängig:** Die Zeile kommt einmal zurück, ohne Geisterzeile und ohne doppelte Zeile in der `<TransitionGroup>`. → Test in Task 3.
2. **Doppelklick aufs Kästchen während des Wegklappens:** Es geht nur eine Statusänderung an den Server. → Test in Task 3.
3. **Server lehnt das Abhaken ab:** Die Zeile steht danach wieder offen und nicht abgehakt da. → Test in Task 3.
4. **Helles Theme oder Palette mit eigenen Farben (`carbonfox`, `dragon`):** Nebentext bleibt lesbar. → Kontrast-Test in Task 2.
5. **Handy (375 px) mit langen Titeln:** Das Runden der Schriftgrößen erzeugt kein waagrechtes Scrollen. → e2e-Test in Task 8.

---

### Task 1: Token-Wächter, neue Tokens, Schriften aufräumen

**Files:**
- Create: `frontend/test/designTokens.test.ts`
- Modify: `frontend/src/design.css` (`:root` ab Z. 7: Tokens ergänzen; `--font-serif` Z. 51 entfernen)
- Modify: `frontend/src/main.ts:7-9` (Serif-Imports raus)
- Modify: `frontend/package.json` (`pnpm remove @fontsource/cormorant-garamond @fontsource/instrument-serif`)
- Modify: `frontend/src/features/auth/LoginView.vue:94`, `frontend/src/features/auth/SetupView.vue:111` (Schrift → `var(--font-ui)`, Größe → `var(--fs-2xl)`)

**Interfaces:**
- Produces: CSS-Tokens `--fs-xs … --fs-2xl`, `--r-pill`, `--dur-page` in `:root`. Test-Datei mit exportfreiem Aufbau: Konstante `PENDING: Record<string, Rule[]>` mit `type Rule = 'radius' | 'font-size' | 'hex' | 'duration'` und `EXCEPTIONS: Record<string, { rules: Rule[]; reason: string }>`. Spätere Tasks ändern nur diese zwei Konstanten.

- [ ] **Step 1: Ausgangslage fotografieren**

Dev-Server laut `CLAUDE.local.md` starten, dann für jede Route (`today tasks habits calendar projects notes goals journal cards review trash settings`) `pnpm shot --route <r> --theme dark` und `--theme light`, dazu `today` und `tasks` mit `--size 375x812`. Ablegen in `frontend/.shots/baseline/` (nicht committen; `.shots` ist bereits ignoriert, prüfen).

- [ ] **Step 2: Wächter-Test schreiben**

`test/designTokens.test.ts` liest rekursiv alle `.vue`/`.css` unter `src/` und meldet je Datei die verletzten Regeln:
- `radius`: `border-radius`-Werte außer `0`, `50%`, `inherit`, `var(--r-…)`, `1px`–`3px`.
- `font-size`: `px`-Werte außerhalb der Token-Definitionen in `design.css` (`--fs-*:`). `em`, `%`, `inherit`, `var(--fs-…)` sind erlaubt.
- `hex`: `#[0-9a-f]{3,8}` in Dateien unter `features/`, `components/`, `views/` und in `App.vue`.
- `duration`: Zahl mit `ms`/`s` in `transition:` oder `transition-duration:` (ohne `0s`).

Prüfungen:
```ts
test('keine festen Werte außerhalb von PENDING/EXCEPTIONS', () => {
  assert.deepEqual(unexpected(scan()), {})
})
test('PENDING ist ehrlich: jede gelistete Datei verletzt die Regel noch', () => {
  assert.deepEqual(stale(scan()), {})
})
```
Mit `TOKENS_PRINT=1` gibt der Test das aktuelle Ergebnis als JSON aus. Damit wird `PENDING` einmalig befüllt. `EXCEPTIONS` startet mit den Paletten-Vorschauen (`features/settings/settings.css` nur, wenn die Hex-Werte dort Vorschau-Felder sind; sonst gehört die Datei in `PENDING`), `components/JarvisOrb.vue` (`hex`) und den Projektfarben-Quellen. Jeder Eintrag bekommt einen `reason`.

- [ ] **Step 3: Test laufen lassen, PENDING befüllen**

Run: `cd frontend && TOKENS_PRINT=1 node --test test/designTokens.test.ts`. Ausgabe nach `PENDING` übernehmen.
Run: `node --test test/designTokens.test.ts`
Expected: PASS (beide Tests)

- [ ] **Step 4: Tokens ergänzen, Serif-Schriften entfernen**

Tokens mit den Werten aus den Global Constraints in `:root`. Größen und Tempo sind palettenunabhängig; `--r-pill` ebenfalls nur in `:root`. Imports in `main.ts`, Pakete, `--font-serif` und die Cormorant-Angaben in Login/Setup entfernen.

- [ ] **Step 5: Gates**

Run: `cd frontend && pnpm type-check && pnpm test && pnpm build`
Expected: alles grün. `grep -rn "Instrument\|Cormorant" src package.json` liefert nichts.

- [ ] **Step 6: Commit**

```bash
git add frontend/test/designTokens.test.ts frontend/src/main.ts frontend/package.json frontend/pnpm-lock.yaml frontend/src/features/auth/LoginView.vue frontend/src/features/auth/SetupView.vue
git add -p frontend/src/design.css   # nur die eigenen Hunks
git commit -m "feat(design): Token-Wächter, Größen-/Tempo-Tokens, nur noch Geist"
```

---

### Task 2: Lesbarer Nebentext in allen Paletten

**Files:**
- Create: `frontend/test/contrast.test.ts`
- Modify: `frontend/src/design.css` (Blöcke `:root`, `[data-theme='light']`, `[data-palette='…']`, `[data-palette='…'][data-theme='light']`)

**Interfaces:**
- Consumes: `design.css` als Text.

- [ ] **Step 1: Failing test schreiben**

`contrast.test.ts` parst jeden Token-Block in `design.css` und löst pro Kombination Palette × Theme die geltenden Werte auf: Palettenblock vor Theme-Block vor `:root`, so wie die Kaskade sie anwendet. Dann rechnet er das WCAG-Kontrastverhältnis aus.
```ts
for (const { palette, theme, vars } of combos()) {
  test(`${palette}/${theme}: --tx-muted auf --bg-0 und --bg-1 ≥ 4.5`, () => {
    assert.ok(ratio(vars['--tx-muted'], vars['--bg-0']) >= 4.5)
    assert.ok(ratio(vars['--tx-muted'], vars['--bg-1']) >= 4.5)
  })
}
```
Kombinationen: `graphit`, `slate2`, `neutral`, `carbonfox`, `dragon` × `dark`, `light`. Wo ein Wert `oklch(...)` oder `color-mix` ist, nach sRGB umrechnen. Für `oklch` reichen die Standardformeln, `color-mix` gibt es in diesen Tokens nicht.

- [ ] **Step 2: Laufen lassen**

Run: `cd frontend && node --test test/contrast.test.ts`
Expected: FAIL für die Paletten, deren `--tx-muted` unter 4,5 liegt (die Ausgabe nennt sie).

- [ ] **Step 3: `--tx-muted` je betroffenem Block minimal anheben**

Nur die Helligkeit verschieben (dunkel: heller, hell: dunkler), bis ≥ 4,5, Farbton bleibt.

- [ ] **Step 4: Laufen lassen**

Run: `node --test test/contrast.test.ts && node --test test/designTokens.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/test/contrast.test.ts
git add -p frontend/src/design.css
git commit -m "fix(design): Nebentext erreicht AA-Kontrast in allen Paletten"
```

---

### Task 3: Abhaken mit Bewegung (Heute und Aufgaben)

**Files:**
- Modify: `frontend/src/design.css:1147-1210` (`.cb`, `.cb.ring`, `.cb.sq`)
- Modify: `frontend/src/features/tasks/components/TaskRow.vue:69-77`
- Modify: `frontend/src/features/tasks/TasksView.vue:382-400` (`.tasklist` → `<TransitionGroup>`)
- Modify: `frontend/src/features/today/components/TodayTaskTable.vue:119-170` (`v-for="x in tasks"` → `<TransitionGroup>`, `aria-checked` folgt dem lokalen Zustand)
- Modify: der Handler hinter `setDone` in `frontend/src/features/today/TodayView.vue` und `toggleTaskStatus` in `TasksView.vue` (optimistisch, Rücknahme bei Fehler)
- Test: `frontend/e2e/smoke.test.mjs` (bestehender Abhaken-Test um Z. 555 bleibt grün; neue Tests dazu)

**Interfaces:**
- Produces: CSS-Klassen in `design.css`: `.cb` animiert bei `[aria-checked='true']` (Füllung im Akzent, `scale(1.1)` über `--dur`, Haken zeichnet sich); Transition-Namen `row` (`.row-leave-active`, `.row-leave-to`, `.row-enter-from`, `.row-enter-active`) mit Wegklappen über `--dur-fold`, Start nach ~350 ms. Später für weitere Listen nutzbar (Task 6).

- [ ] **Step 1: Failing e2e-Tests schreiben** (Muster wie der bestehende Test bei Z. 555)

```js
test('Abhaken: Zeile klappt weg, Rückgängig bringt sie genau einmal zurück', …)
//  checkbox klicken → aria-checked="true" sofort → nach 1 s ist die Zeile aus der offenen Liste weg
//  → Rückgängig im Toast → Zeile mit gleichem Titel genau 1× sichtbar
test('Abhaken: Doppelklick schickt nur eine Statusänderung', …)
//  page.on('request') zählt PATCH auf /api/tasks/<id> mit status → genau 1
test('Abhaken: Server-Fehler stellt die Zeile wieder her', …)
//  page.route PATCH /api/tasks/* → 500; klicken → nach 1 s Zeile sichtbar, aria-checked="false"
```
Alle drei für die Aufgaben-Seite; den ersten auch für Heute (Zeile landet in „Erledigt heute“).

- [ ] **Step 2: Laufen lassen**

Run: `make e2e` (im Repo-Root)
Expected: FAIL. Mindestens der Doppelklick-Test und der „sofort aria-checked“-Teil.

- [ ] **Step 3: Umsetzen**

Lokale Menge `checking: Set<string>` je Liste: Beim Klick kommt die ID hinein, `aria-checked` ist sofort `true`, und weitere Klicks werden ignoriert, solange die ID drin ist. Fehler: ID raus, Status zurück. Wegklappen nur, wenn die Zeile die gefilterte Liste wirklich verlässt (`<TransitionGroup name="row">` erledigt das von selbst). In Ansichten, die Erledigtes zeigen, bleibt die Zeile durchgestrichen stehen.

- [ ] **Step 4: Laufen lassen**

Run: `make e2e && cd frontend && pnpm test`
Expected: PASS

- [ ] **Step 5: Sichtprüfung**

Ein Playwright-Skript im Scratchpad klickt ein Kästchen auf `/tasks`, liest nach 80 ms `getComputedStyle(cb).transform` (≠ `none`) und nach 800 ms die Zeilenzahl aus. Ein Screenshot (Zuschnitt) der Zeile mitten in der Animation.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/features/tasks/components/TaskRow.vue frontend/src/features/today/components/TodayTaskTable.vue frontend/src/features/today/TodayView.vue frontend/e2e/smoke.test.mjs
git add -p frontend/src/design.css frontend/src/features/tasks/TasksView.vue
git commit -m "feat(tasks): Abhaken mit Bewegung, optimistisch und mit Rücknahme"
```

---

### Task 4: Seitenwechsel, Dialoge, Sheets, Popover

**Files:**
- Modify: `frontend/src/App.vue:636` (`<RouterView v-slot="{ Component }"><Transition name="page"><component :is="Component" /></Transition></RouterView>`)
- Modify: `frontend/src/design.css` (Transition `page`; einheitliche Ein-/Ausblendung für Dialog, Sheet, Popover und PrimeVue-ConfirmPopup)
- Test: `frontend/e2e/smoke.test.mjs`

**Interfaces:**
- Consumes: `--dur-page` aus Task 1.
- Produces: Transition-Namen `page` (nur Einblenden: `.page-enter-from { opacity: 0; transform: translateY(4px) }`, `.page-enter-active` über `--dur-page`; keine Leave-Regel, also kein Überlappen) und `pop` (Dialog/Popover: Opacity + `scale(.98→1)`) sowie `sheet` (von der Seite) über `--dur-page`.

- [ ] **Step 1: Failing e2e-Test**

```js
test('Seitenwechsel: neue Seite blendet ein, alte ist sofort weg', …)
//  von /today auf /tasks navigieren → direkt danach genau ein Element in main.content
//  → das Kind hat die Klasse page-enter-active
```

- [ ] **Step 2: Laufen lassen** – Run: `make e2e` – Expected: FAIL

- [ ] **Step 3: Umsetzen**

`page` wie im Interfaces-Block. Die bestehenden Dialog-, Sheet- und Popover-Komponenten finden (`grep -rn "<Transition\|v-dialog\|sheet" src --include='*.vue'`) und auf `pop`/`sheet` umstellen. Eigene Dauer-/Kurvenwerte dort entfernen. ConfirmPopup über seine CSS-Klassen in `design.css` angleichen.

- [ ] **Step 4: Laufen lassen** – Run: `make e2e && cd frontend && pnpm test` – Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/App.vue frontend/e2e/smoke.test.mjs <geänderte Dialog-Komponenten>
git add -p frontend/src/design.css
git commit -m "feat(design): einheitliche Bewegung für Seiten, Dialoge und Sheets"
```

---

### Task 5: Einstellungen auf Tokens

**Files:**
- Modify: `frontend/src/features/settings/settings.css`, `frontend/src/views/SettingsView.vue` bzw. `frontend/src/features/settings/**`
- Modify: `frontend/test/designTokens.test.ts` (Einträge aus `PENDING` streichen; Paletten-Vorschauen als `EXCEPTIONS` mit `reason`)

- [ ] **Step 1: Einträge aus `PENDING` streichen**

Run: `cd frontend && node --test test/designTokens.test.ts` – Expected: FAIL und listet die Settings-Stellen.

- [ ] **Step 2: Stellen ersetzen**

Hex → Token (fehlender Token: in **allen** Palettenblöcken von `design.css` ergänzen). Radius nach Faustregel (klein `--r-s`, Karten/Eingaben/Zeilen `--r-m`, Dialoge/Sheets `--r-l`, Pille `--r-pill`). Größen auf den nächsten `--fs-*`. Transitions auf `--dur`/`--dur-fold`/`--dur-page`. Eigene `prefers-reduced-motion`-Regeln, die nur Bewegung abschalten, entfernen; der globale Block `design.css:2642` deckt sie ab.

- [ ] **Step 3: Laufen lassen** – Run: `node --test test/designTokens.test.ts && node --test test/contrast.test.ts && pnpm type-check` – Expected: PASS

- [ ] **Step 4: Sichtprüfung** – `pnpm shot --route settings` in dark und light, Zuschnitt neben die Ausgangslage legen. Erlaubt sind nur bewusste Unterschiede (Radius, Größe ±1 px).

- [ ] **Step 5: Commit** – `git commit -m "refactor(settings): nur noch Design-Tokens"`

---

### Task 6: Planungs-Seiten auf Tokens

Gleiches Vorgehen wie Task 5 (Steps 1–5) für `features/today`, `features/tasks`, `features/projects`, `features/habits`, `features/goals`, `features/review`, `features/trash`. Zusätzlich: Listen, die beim Hinzufügen oder Entfernen springen (Gewohnheiten, Ziele, Projekte), bekommen `<TransitionGroup name="row">` aus Task 3. Sichtprüfung: `today tasks habits projects goals review trash` in dark, dazu `today` in light.

Commit: `refactor(design): Planungs-Seiten nur noch mit Tokens`

---

### Task 7: Schreib- und Lern-Seiten, gemeinsame Komponenten, App-Rahmen

Gleiches Vorgehen wie Task 5 für `features/notes`, `features/journal`, `features/cards`, `features/auth`, `components/`, `App.vue`. Die unversionierten Änderungen in den Notiz-Dateien vorher mit Mirac klären (Global Constraints). `components/JarvisOrb.vue` bleibt Ausnahme für `hex` und Endlos-Animation. Sichtprüfung: `notes journal cards` in dark, dazu `notes` in light.

Commit: `refactor(design): Notizen, Journal, Karten und Rahmen nur noch mit Tokens`

---

### Task 8: Kalender und Fremd-Oberflächen, Doku, Abnahme

**Files:**
- Modify: `frontend/src/calendar.css` (FullCalendar), die Theme-Overrides für md-editor-v3 und CodeMirror (`grep -rln "md-editor\|cm-" src --include='*.css' --include='*.vue'`), PrimeVue `Message`
- Modify: `frontend/test/designTokens.test.ts` (`PENDING` ist danach leer: `{}`)
- Modify: `docs/design-system/tokens.css` (Kopfkommentar: veraltet, Quelle ist `frontend/src/design.css`; falsche Palettennamen entfernen)
- Modify: `AGENTS.md` (kurzer Abschnitt: Größen-, Radius- und Tempo-Tokens, Faustregel Radius, Wächter-Test)
- Test: `frontend/e2e/smoke.test.mjs`

- [ ] **Step 1: Failing e2e-Test für mobil**

```js
test('Handy 375 px: kein waagrechtes Scrollen mit langen Titeln', …)
//  Viewport 375x812, Aufgabe mit 120-Zeichen-Titel anlegen
//  für /today /tasks /projects /habits /notes:
//  document.scrollingElement.scrollWidth <= innerWidth
```

- [ ] **Step 2: Laufen lassen** – Run: `make e2e` – Expected: PASS oder FAIL. Bei FAIL zeigt die Ausgabe die Seite, deren Rundung überläuft; dort beheben.

- [ ] **Step 3: Fremd-Oberflächen angleichen**

Wie Task 5 Step 2. Ziel: Kalender, Editor und Popups sind vom Rest nicht unterscheidbar. Excalidraw bleibt unverändert.

- [ ] **Step 4: `PENDING = {}` setzen, alles laufen lassen**

Run (Repo-Root): `make check && make e2e`
Expected: alles grün.

- [ ] **Step 5: Abnahme-Sichtprüfung**

Alle Routen in dark und light (`graphit`), Stichprobe `dragon` (`today`, `tasks`), mobil `today`/`tasks`. Je Route ein Vergleich mit `.shots/baseline/`. `prefers-reduced-motion` per Playwright `emulateMedia({ reducedMotion: 'reduce' })`: Abhaken auf `/tasks` ohne Transform (Computed Style).

- [ ] **Step 6: Doku, Waypoint, Commit**

`.waypoint.json` Aufgabe 82 → `DONE`.
```bash
git add frontend/src/calendar.css frontend/test/designTokens.test.ts frontend/e2e/smoke.test.mjs docs/design-system/tokens.css AGENTS.md <Editor-Overrides>
git commit -m "refactor(design): Kalender und Editoren angeglichen, Wächter ohne offene Dateien"
```
