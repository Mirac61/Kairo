# Kairo-Optik vereinheitlichen (Teilprojekt B)

Stand: 2026-11-29 · Status: Entwurf, wartet auf Freigabe

## Warum

Mirac öffnet Kairo kaum noch. Die Gründe, die er selbst nennt: Es packt ihn nicht, Eintragen fühlt sich nach Arbeit an, und Kairo „fühlt sich nie homogen an“. Gewünscht ist ein **ruhiges Werkzeug, das sich gut anfühlt** (Vorbild Things 3 / Linear), mit KI als Möglichkeit, nicht als Mittelpunkt. Keine Figur und keine Belohnungsspiele.

Das Gesamtvorhaben besteht aus drei Teilprojekten. Mirac hat diese Reihenfolge gewählt:

1. **B: Optik vereinheitlichen** (dieses Dokument)
2. A: Morgen-Ritual, Überfälliges ohne Vorwurf, ruhende Projekte, neuer Text der ntfy-Meldung
3. Navigation verschlanken (11 Bereiche)

## Gewählte Richtung

Im visuellen Vergleich (drei Entwürfe: A Aufgeräumt, B Papier, C Nacht) hat Mirac **A · Aufgeräumt** gewählt:

> Dein jetziges Kairo, konsequent: eine Schrift, ein Radius, Bernstein als einzige Akzentfarbe. Schnelle, knappe Bewegungen. Kleinster Umbau.

Der Entwurf liegt in `.superpowers/brainstorm/27108-1795959157/content/look-richtungen.html` (Karte A). Er definiert das Gefühl, nicht die Pixel.

## Ziele

- **Aus einem Guss:** Jede Seite nutzt dieselben Bausteine (Schrift, Größen, Radien, Farben, Tempo). Zwei Seiten nebeneinander sollen erkennbar dieselbe App sein.
- **Bewegung, die Orientierung gibt:** Seitenwechsel, Abhaken, Listen und Dialoge bewegen sich einheitlich, knapp und schnell.
- **Abhaken fühlt sich gut an:** Das Kästchen füllt sich im Akzent und federt leicht (Skalierung ca. 1,1), der Haken zeichnet sich, der Text wird durchgestrichen, kurz danach klappt die Zeile weg (wie Karte A im Entwurf).
- **Gleich in allen Themes:** Alles gilt für hell/dunkel und alle Paletten.

## Nicht-Ziele (gehören zu A oder später)

- Keine neuen Funktionen und keine geänderten Abläufe.
- Kein Morgen-Ritual, kein Hinweis auf ruhende Projekte, keine neuen Texte für Überfälliges („Liegt noch da“ im Entwurf war nur Platzhalter für A).
- Keine Änderung an der ntfy-Meldung.
- Navigation und Bereiche bleiben, wie sie sind.
- Die VSCodium-Extension (`extension/`) bleibt außen vor. Sie folgt dem Editor-Theme.
- Excalidraw-Zeichenfläche (Canvas, React) bleibt unverändert. Bekannte Ausnahme.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Kairo sieht danach **anders** aus statt **ruhiger**. Es ist eine Konsolidierung, kein Redesign.
- Bewegung, die bremst oder auffällt: nichts über ca. 300 ms, nichts in Schleife, nichts, was beim schnellen Arbeiten im Weg steht.
- Gefühlte Optik wird schlechter, weil Kontrast oder Lesbarkeit leiden.
- Halbfertig: einige Seiten neu, andere alt. Lieber in kleinen Schritten, die jeweils ganz fertig sind.

## Ausgangslage (Bestandsaufnahme 2026-11-29)

**Quelle der Wahrheit ist `frontend/src/design.css`.** `docs/design-system/tokens.css` ist veraltet (nennt die Paletten „Neutral, Warm, Kühl, Pflaume“, die es so nicht mehr gibt) und wird nicht von der App geladen.

Themes: `data-theme` = `dark | light` (plus `system`), `data-palette` = `graphit` (Standard) `| slate2 | neutral | carbonfox | dragon` (`lib/prefs.ts`). Radius-Werte unterscheiden sich je Palette (z. B. `--r-s` 6 px vs. 8 px). Das bleibt so; die Konsolidierung heißt, dass alle Stellen die Variablen nutzen.

Vorhandene Tokens: `--bg-*`, `--br-*`, `--tx-*`, `--a-*`, `--p-*`, `--r-s/m/l`, `--dur` (130 ms), `--ease`, `--dur-fold` (300 ms), `--ease-fold`, `--font-ui/serif/mono`.

Abweichungen:

| Bereich | Befund |
|---|---|
| Radien | ~100 feste Werte neben den Tokens: 6px, 4px, 8px, 3px, 2px, 7px, 10px, 5px, 12px, 9px, 16px, 1px; Pille dreifach (99px, 999px, 9999px) |
| Schriftgrößen | 24 verschiedene Werte, u. a. 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5, 15, 15.5, 16, 18, 22, 28, 34 px und diverse `em`; keine Größen-Tokens |
| Schriften | Geist + Geist Mono werden genutzt. Instrument Serif wird geladen, aber nirgends verwendet. Cormorant Garamond nur auf Login/Setup |
| Farben | Feste Hex-Werte in Komponenten: `features/settings/settings.css` (33), `GoalCoverBanner.vue` (3), `GoalDetailModal.vue` (2), `FileEditor.vue` (2), `NoteEditor.vue`, `JarvisOrb.vue` |
| Tempo | `var(--dur)` 147-mal genutzt, daneben fest 120/140/150/160 ms, 0.2–0.3 s mit `ease`/`ease-out` |
| Bewegung | `RouterView` in `App.vue` ohne Übergang. Nur 3 Dateien nutzen `<Transition>`. `prefers-reduced-motion` verstreut in 8 Dateien |
| Abhaken | Heute (`TodayTaskTable.vue`) und Aufgaben (`TaskRow.vue`) haben je eigene Kästchen ohne Animation |
| Fremd-Oberflächen | FullCalendar (`calendar.css`, 16 KB), md-editor-v3, CodeMirror, PrimeVue (`ConfirmPopup`, `Message`) |

Hinweis: Auf dem Branch `feat/nacht-verbesserungen` liegen unversionierte Änderungen u. a. an `design.css`. Sie gehören zur Ausgangslage und werden vor Beginn committet oder bewusst beiseitegelegt.

## Ansätze

| Ansatz | Was | Abwägung |
|---|---|---|
| **1. Aufräumen mit Bordmitteln (gewählt)** | Alles auf die vorhandenen Tokens ziehen, fehlende Tokens (Schriftgrößen) ergänzen, Bewegung mit CSS-Transitions und Vues `<Transition>` | Kein neues Paket, kleinster Umbau, passt zu Richtung A. Federn nur über `cubic-bezier`, das reicht für A |
| 2. Dazu motion-v | Wie 1, plus Bibliothek für Federn und Gesten | Mehr Möglichkeiten, aber zusätzliche Abhängigkeit für Effekte, die A nicht braucht |
| 3. Seite für Seite neu bauen | Jede Ansicht neu gestalten | Am konsequentesten, aber viel Arbeit und hohes Risiko, halbfertig liegen zu bleiben |

Gewählt wurde 1 (Entscheidung Claude, da Mirac nach Ergebnis statt nach Technik gefragt hat). Grund: Entwurf A ist vollständig mit reinem CSS gebaut.

## Entwurf

### 1. Schrift

> **Nachtrag 2026-11-29:** Mirac gefällt Geist nicht und hat im Entwurf der neuen Startseite („Ein Licht“) **Schibsted Grotesk** gewählt. Sie ersetzt Geist als UI-Schrift. Noch nicht in der App umgesetzt; das passiert mit dem Umbau der Startseite. Dort kommen auch die dort verwendeten Größen (32/16/14/12) auf den Tisch. Der Rest dieses Abschnitts beschreibt den bereits gebauten Stand.

- Eine Schriftfamilie: **Geist** für alles, **Geist Mono** für Zahlen, Zeiten und Code.
- Instrument Serif und Cormorant Garamond entfallen (Imports in `main.ts`, Paket-Abhängigkeiten, `--font-serif`). Login und Setup nutzen Geist.
- Neue Größen-Tokens, auf die alle `font-size`-Angaben abgebildet werden:
  `--fs-xs: 11px · --fs-s: 12px · --fs-m: 13px · --fs-base: 14px · --fs-l: 16px · --fs-xl: 20px · --fs-2xl: 28px`
  Zwischenwerte (10.5, 11.5, 12.5, 13.5, 14.5, 15, 15.5) werden auf den nächsten Token gerundet. `em`-Angaben in Editor-Inhalten (Markdown-Überschriften) dürfen bleiben, wenn sie relativ zu einem Token stehen.
- Gewichte: 400, 500, 600 (wie heute, keine weiteren).

### 2. Radien

- Nur noch `--r-s`, `--r-m`, `--r-l`, dazu ein neues `--r-pill: 999px` und `50%` für Kreise.
- Faustregel: Kleines (Kästchen, Chips, Badges) `--r-s`, Karten/Eingaben/Zeilen `--r-m`, Dialoge/Sheets `--r-l`. Feine Werte (1–3 px) für Balken und Markierungen dürfen bleiben, wenn sie bewusst klein sind; sie bekommen dann einen Kommentar.

### 3. Farben

- Keine festen Hex-Werte in Komponenten. Alles über `--bg-*`, `--br-*`, `--tx-*`, `--a-*`, `--p-*`. Wo ein Token fehlt, wird er in `design.css` für alle Paletten ergänzt.
- Farbdisziplin aus `06_DESIGN_REVIEW.md` bleibt: Akzent = „jetzt“, Rot = „überfällig“, sonst Graustufen.
- Ausnahme: Datei-Inhalte, die bewusst feste Farben haben (z. B. Projektfarben-Auswahl, Jarvis-Kugel), bleiben, wenn sie aus `--p-*` oder einer dokumentierten Konstante kommen.
- Nebentexte müssen WCAG AA erfüllen (4,5:1). Wo `--tx-muted` darunter liegt, wird der Token angehoben, nicht die Einzelstelle.

### 4. Bewegung

Tempo-Tokens (vorhandene behalten, eine Stufe ergänzen):

- `--dur` 130 ms / `--ease`: Hover, Fokus, Farbwechsel, Kästchen
- `--dur-fold` 300 ms / `--ease-fold`: Ein- und Ausklappen, Zeile verschwindet
- neu `--dur-page` ca. 160 ms: Seitenwechsel, Dialog/Sheet öffnen

Alle festen ms-Werte in Transitions werden auf diese Tokens abgebildet. Endlos-Animationen bleiben nur, wo sie Status zeigen (Timer läuft, Jarvis hört zu).

Konkrete Bewegungen:

- **Seitenwechsel:** `RouterView` in `App.vue` bekommt einen `<Transition>`: kurzes Überblenden mit 4–6 px Versatz nach oben, `--dur-page`. Kein Gleiten zwischen Seiten.
- **Abhaken:** eine gemeinsame CSS-Klasse (z. B. `.ck` / `.is-done` in `design.css`), die `TaskRow.vue` und `TodayTaskTable.vue` beide nutzen. Ablauf wie Karte A: Kästchen füllt sich und skaliert auf ~1,1 (`--dur`), Haken zeichnet sich (stroke-dashoffset), Text grau und durchgestrichen, nach ~350 ms klappt die Zeile weg (`--dur-fold`, über `grid-template-rows`). Rückgängig-Toast bleibt wie heute.
- **Listen:** Neue Einträge blenden kurz ein, entfernte klappen weg (`<TransitionGroup>` dort, wo heute Listen ohne Übergang springen: Aufgaben, Heute, Gewohnheiten).
- **Dialoge, Sheets, Popover:** einheitlich Überblenden + leichtes Skalieren (0,98 → 1) bzw. Einschieben von der Seite für Sheets, `--dur-page`. PrimeVue-ConfirmPopup bekommt dieselbe Bewegung.
- **Hover:** nur Hintergrund/Farbe, `--dur`. Kein Springen, kein Schatten-Aufpoppen.
- **Reduzierte Bewegung:** Ein globaler Block in `design.css` unter `@media (prefers-reduced-motion: reduce)` setzt die Tempo-Tokens auf ~0 und schaltet Transformationen ab. Die 8 verstreuten Einzelregeln werden entfernt, wenn der globale Block sie abdeckt.

### 5. Fremd-Oberflächen

- FullCalendar, md-editor-v3, CodeMirror, PrimeVue: Farben, Radien, Schrift und Größen nur über die Kairo-Tokens (wie `calendar.css` es teils schon macht). Ziel: nicht vom Rest unterscheidbar.
- Excalidraw bleibt unverändert (Canvas).

### 6. Aufräumen

- `docs/design-system/tokens.css` und `components.css`: auf den Stand von `design.css` bringen oder als veraltet markieren und auf `design.css` verweisen (Entscheidung beim Bauen, Hauptsache nicht widersprüchlich).
- Die neuen Regeln (Größen-Tokens, Radius-Faustregel, Tempo-Tokens) kurz in `docs/02_ARCHITECTURE.md` oder `AGENTS.md` festhalten, damit künftige Änderungen nicht wieder abweichen.

## Reihenfolge (jeder Schritt in sich fertig)

1. Ausgangslage sichern: Screenshots je Route in dark/light und mobil (`pnpm shot`, Budget-Regeln aus `CLAUDE.local.md` beachten)
2. Tokens: Schriftgrößen, `--r-pill`, `--dur-page`, reduzierte Bewegung global; Serif-Schriften raus
3. Gemeinsame Bewegungen: Seitenwechsel, Abhaken, Dialoge/Sheets
4. Seiten nacheinander auf Tokens ziehen (Radien, Größen, Farben, Tempo), Einstellungen zuerst (größter Ausreißer)
5. Fremd-Oberflächen angleichen
6. Doku nachziehen

## Prüfung

- Gates: `make check` (gofmt/vet/test, type-check, Unit-Tests, Build, Extension) und `make e2e`.
- Vorher/Nachher-Screenshots je Route in dark/light, Standardpalette `graphit`, plus Stichprobe einer zweiten Palette (`dragon`) und mobil.
- Abschluss-Grep als Abnahme: keine festen `border-radius`-px außer kommentierten Feinwerten, keine `font-size`-px außerhalb der Tokens, keine Hex-Werte in `features/` und `components/` außer dokumentierten Ausnahmen, keine festen ms-Werte in Transitions.
- Kontrast der Nebentexte messen (axe/Lighthouse), nicht schätzen.
- Ausprobieren mit `prefers-reduced-motion`.

## Entscheidungen nach dem Reviewer-Check (Claudes Wahl, Mirac kann widersprechen)

- **Abhaken, Verhalten:** Die Animation startet sofort (optimistisch), nicht erst nach der Server-Antwort. Schlägt der Aufruf fehl, kommt die Zeile zurück, wie heute beim Fehlerfall. Wegklappen nur, wenn die Zeile die aktuelle Liste wirklich verlässt (Filter blendet Erledigtes aus; auf Heute wandert sie in „Erledigt heute“). In Ansichten, die Erledigtes zeigen, bleibt es beim Durchstreichen. Rückgängig blendet die Zeile mit derselben Bewegung wieder ein (`<TransitionGroup>` auf der gefilterten Liste).
- **Paletten-Vorschauen sind Ausnahme:** Die Farbfelder, die Paletten in den Einstellungen und in `design.css` (`--p0`, `--q1` …) vorschauen, bleiben feste Farben und stehen auf der Ausnahmeliste der Abnahme-Prüfung. Gleiches gilt für Projektfarben und die Jarvis-Kugel.
- **Kontrast:** WCAG AA (4,5:1) für Nebentext gilt in allen Paletten und beiden Themes. Wo `--tx-muted` darunter liegt, wird der Token so wenig wie nötig angehoben. Eine kleine sichtbare Änderung ist der Preis; Lesbarkeit wird nicht geopfert.
- **Seitenwechsel:** Nur die neue Seite blendet ein (kein Ausblenden der alten, kein Überlappen), `--dur-page`, kleiner Versatz. Die Scroll-Position verhält sich wie heute.
- **Tests:** Unit- und e2e-Tests dürfen angepasst werden, wo sie auf sofortiges Verschwinden von Zeilen oder auf die alte Markup-Struktur bauen. Das Verhalten, das sie prüfen, bleibt.

## Offen für den Bauenden

- Genaue Abbildung jeder Zwischen-Schriftgröße auf einen Token, wo das Runden das Layout sichtbar verschiebt.
- Ob `TaskRow` und `TodayTaskTable` nur die Abhaken-Klasse teilen oder ganz zu einer Zeile zusammengeführt werden. Mindestens die Klasse; Zusammenlegen nur, wenn es den Code kleiner macht.
- Welche Listen konkret `<TransitionGroup>` bekommen, nach dem Prinzip „wo heute etwas springt“.
