# Schnelles Erfassen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vom iPhone-Kurzbefehl aus eine Aufgabe oder Idee mit einem Tipp in Kairo speichern, ohne dass Text verloren geht.

**Architecture:** Nur Frontend. Der vorhandene Link `/tasks?new=1&text=…` bleibt der Einstieg. Ideen werden im Browser über die vorhandene Notizen-API in `Ideen.md` eingefügt, mit Versionsprüfung. Login-Umleitungen merken sich ein geprüftes, Kairo-internes Ziel.

**Tech Stack:** Vue 3, Vue Router, TypeScript, `node --test`, Playwright (`frontend/e2e/smoke.test.mjs`). Keine neue Abhängigkeit, keine Backend-Änderung.

**Spec:** `docs/superpowers/specs/2026-11-29-kairo-schnelles-erfassen-design.md`

## Global Constraints

- Knöpfe heißen genau **„Als Aufgabe“** und **„Als Idee“**, sichtbar sobald Text im Feld steht; Eingabetaste legt weiter eine Aufgabe an.
- Ablage: `Ideen.md` im Notizen-Hauptordner, neueste oben unter `# Ideen`, Zeile `- JJJJ-MM-TT Text`. Keine Kürzel-Auswertung; mehrere Zeilen werden mit Leerzeichen verbunden.
- Meldung genau **„Idee gespeichert“**; das Feld wird erst nach Erfolg geleert, bei jedem Fehler bleibt der Text.
- Bei Konflikt neu lesen und genau **einmal** wiederholen; nie mit `force` speichern.
- Login-Ziele nur innerhalb von Kairo.
- Jeder neue Text braucht eine Übersetzung in `frontend/src/lib/en.ts`. Nur Design-Tokens (`test/designTokens.test.ts`), keine Tastenkürzel in Kästen.
- **Nicht committen und nicht auf den Pi deployen, außer Mirac verlangt es.** Der Arbeitsbaum enthält bereits uncommittete Änderungen (Startseite, neuer Stil), teils in denselben Dateien (`TasksView.vue`, `en.ts`, `e2e/smoke.test.mjs`, `docs/PI_DEPLOYMENT.md`). Nichts davon zurücksetzen. Jede Aufgabe endet deshalb mit einem geprüften Zwischenstand statt mit einem Commit.
- Nie gegen die laufende Instanz auf `:8742` testen. e2e immer mit `make e2e` (testet das gebaute Binary).
- Keine echten Adressen in Dateien: `<wg-ip>`.

## Review Focus

1. Die Anmeldung läuft ab, während Text im Feld steht, dann Tipp auf einen Knopf: Der Text ist nach dem Anmelden wieder im Feld. (Aufgabe 3)
2. Text mit `&`, `#`, `+`, `%` und Umlauten im Link: kommt unverändert an. (Aufgabe 1)
3. Doppelter Tipp auf einen Knopf: genau einmal gespeichert. (Aufgabe 3)
4. Erster Besuch in einem neuen Browser über den Link: Der Rundgang verdeckt das Feld nicht. (Aufgabe 1)
5. `Ideen.md` mit Frontmatter oder Windows-Zeilenenden ohne Überschrift: bleibt gültig. (Aufgabe 2)

---

### Aufgabe 1: Der Link übersteht die Anmeldung

**Files:**
- Create: `frontend/src/lib/redirect.ts`, `frontend/test/redirect.test.ts`
- Modify: `frontend/src/router/index.ts` (Guard und `setUnauthorizedHandler`), `frontend/src/features/auth/LoginView.vue` (`onSubmit`), `frontend/src/App.vue` (Rundgang beim ersten Start)
- Test: `frontend/e2e/smoke.test.mjs`

**Interfaces:**
- Produces: `safeRedirect(target: unknown): string` (geprüftes internes Ziel, sonst `'/'`), `captureLink(text: string): string` (`/tasks?new=1&text=` + `encodeURIComponent(text)`)

- [ ] **Step 1: Unit-Test schreiben** (`test/redirect.test.ts`)

```ts
test('internes Ziel bleibt, alles andere geht nach /', () => {
  const link = captureLink('Heizung & Bad #1 +2 100% über')
  assert.equal(safeRedirect(link), link)
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '/\t/evil.example',
    'tasks', '', undefined, ['/a', '/b'], '/login', '/login?redirect=/x', '/setup'])
    assert.equal(safeRedirect(bad), '/', String(bad))
})
```

- [ ] **Step 2:** `cd frontend && node --test test/redirect.test.ts` → FAIL (Modul fehlt)
- [ ] **Step 3: `lib/redirect.ts` implementieren.** Gültig ist nur ein String, der mit genau einem `/` beginnt, keinen Backslash, Leerraum oder Steuerzeichen enthält und nicht `/login` oder `/setup` ist.
- [ ] **Step 4:** Test erneut → PASS
- [ ] **Step 5: e2e schreiben.** Eigener Testblock mit zweitem Server (`KAIRO_AUTH=true`, Port `8814`, eigener Temp-Ordner, am Ende beendet; Port, DB, Token, Config und Notizordner alle überschreiben). Konto per `POST /api/auth/register` anlegen (`e2e@example.test`, `e2e-passwort-123`). Neuer Browser-Kontext **ohne** `skipTour`, `text = 'Heizung & Bad #1 +2 100% über'`, `goto(base2 + '/tasks?new=1&text=' + encodeURIComponent(text))`. Assertions: URL-Pfad ist `/login`; nach Ausfüllen von `input[type=email]`, `input[type=password]` und Klick auf `button[type=submit]` hat die Combobox `Neue Aufgabe hinzufügen` genau den Wert `text`; danach kommt `.tour` 0-mal vor (nicht `.tour-card`: das gibt es erst nach dem Willkommensdialog, die Prüfung wäre immer grün).
- [ ] **Step 6: Verdrahten.**
  - Guard: Wird ein nicht Angemeldeter nach `/login` geschickt, mit `query: { redirect: to.fullPath }`. `/setup` unverändert.
  - `setUnauthorizedHandler`: ebenso mit `router.currentRoute.value.fullPath`.
  - `LoginView.onSubmit`: `router.replace(safeRedirect(route.query.redirect))`.
  - `App.vue`: Der Rundgang öffnet beim ersten Start nicht, wenn Kairo über einen Link mit `text` geladen wurde. Beim Beobachter ist die Route noch nicht aufgelöst, deshalb den beim Laden gemerkten `location.search` prüfen (auch kodiert in `redirect`). Der Rundgang gilt dabei nicht als gesehen.
- [ ] **Step 7:** `make e2e` → alle Tests PASS
- [ ] **Step 8: Zwischenstand:** `git diff --stat`, nicht committen.

### Aufgabe 2: Ideen in eine Notiz einfügen

**Files:**
- Create: `frontend/src/lib/ideas.ts`, `frontend/test/ideas.test.ts`

**Interfaces:**
- Produces:
  - `IDEAS_PATH = 'Ideen.md'`
  - `addIdea(content: string, text: string, day: string): string`
  - `type IdeaIO = { read(path: string): Promise<{ content: string; mtime: string }>; create(path: string): Promise<{ mtime?: string }>; save(path: string, content: string, mtime: string): Promise<unknown> }`
  - `saveIdea(text: string, day: string, io: IdeaIO): Promise<void>`
- Das Modul importiert nichts aus `@/…` (damit `node --test` es lädt); Fehler werden an `status` (404, 409) erkannt.

- [ ] **Step 1: Tests schreiben**

```ts
const d = '2026-11-29'
test('addIdea: Überschrift, Reihenfolge, Zeilen', () => {
  assert.equal(addIdea('', 'Heizung prüfen', d), '# Ideen\n\n- 2026-11-29 Heizung prüfen\n')
  assert.equal(addIdea('# Ideen', 'Neu', d), '# Ideen\n\n- 2026-11-29 Neu\n')
  assert.equal(addIdea('# Ideen\n\n- 2026-11-28 Alt\n', 'Neu', d), '# Ideen\n\n- 2026-11-29 Neu\n- 2026-11-28 Alt\n')
  assert.equal(addIdea('', '  erste\n zweite\r\n\tdritte ', d), '# Ideen\n\n- 2026-11-29 erste zweite dritte\n')
  assert.equal(addIdea('', '#Uni @fr', d), '# Ideen\n\n- 2026-11-29 #Uni @fr\n')
})
test('addIdea: ohne Überschrift bleibt alles erhalten', () => {
  assert.equal(addIdea('Eigener Text\n', 'Neu', d), '- 2026-11-29 Neu\n\nEigener Text\n')
  assert.equal(addIdea('## Ideen\n', 'Neu', d), '- 2026-11-29 Neu\n\n## Ideen\n')
  assert.equal(addIdea('---\ntags: [a]\n---\nText\n', 'Neu', d), '---\ntags: [a]\n---\n- 2026-11-29 Neu\n\nText\n')
  assert.equal(addIdea('# Ideen\r\n\r\n- alt\r\n', 'Neu', d), '# Ideen\r\n\r\n- 2026-11-29 Neu\r\n- alt\r\n')
})
```

Für `saveIdea` mit einem Fake-`IdeaIO` (Fehler als `Object.assign(new Error(), { status })`), je ein Test:

| Name | Fake | Erwartung |
|---|---|---|
| `legt fehlende Notiz an` | `read` 404, `create` liefert `mtime: 'm0'` | genau ein `save` mit `'m0'` und `# Ideen` im Inhalt |
| `Anlegen kollidiert` | `read` erst 404, dann ok; `create` 409 | Inhalt enthält alten Text und neue Zeile |
| `ein Konflikt wird wiederholt` | erstes `save` 409, zweites `read` liefert fremde Zeile | 2× `read`, 2× `save`, fremde und neue Zeile im Ergebnis |
| `zweiter Konflikt gibt auf` | `save` immer 409 | wirft mit `status === 409`, genau 2× `save` |
| `anderer Fehler sofort` | `save` 500 | wirft, genau 1× `save` |
| `leseFehler legt nichts an` | `read` 500 | wirft, 0× `create`, 0× `save` |

- [ ] **Step 2:** `node --test test/ideas.test.ts` → FAIL
- [ ] **Step 3: `lib/ideas.ts` implementieren.** Überschrift ist nur eine Zeile `# Ideen` (nachfolgende Leerzeichen erlaubt). Ohne Überschrift kommt die Zeile an den Anfang, bei Frontmatter direkt dahinter; folgt kein Listenpunkt, trennt eine Leerzeile. Zeilenenden der Datei beibehalten.
- [ ] **Step 4:** Test erneut → PASS
- [ ] **Step 5: Zwischenstand:** `pnpm test && pnpm type-check` → PASS, nicht committen.

### Aufgabe 3: Zwei Knöpfe in der Schnelleingabe

**Files:**
- Modify: `frontend/src/composables/useFreeSlot.ts`, `frontend/src/api/client.ts` (`getToday`), `frontend/src/features/tasks/components/TaskQuickAdd.vue`, `frontend/src/features/tasks/TasksView.vue`, `frontend/src/composables/useUndo.ts`, `frontend/src/components/UndoToast.vue`, `frontend/src/lib/en.ts`
- Test: `frontend/e2e/smoke.test.mjs`

**Interfaces:**
- Consumes: `captureLink`, `saveIdea`, `IDEAS_PATH`, `IdeaIO` (mit `readNote`, `createNote`, `saveNote` aus `@/api/client`; `saveNote` ohne `force`)
- Produces: Ereignis `(e: 'idea-saved'): void`; `offer(text: string, revert?: () => unknown, show?: () => unknown)`; ohne `revert` zeigt der Toast kein „Rückgängig“

- [ ] **Step 1: e2e schreiben** (Server ohne Anmeldung, außer beim letzten Punkt)
  - `idee speichern`: `/tasks?new=1&text=Idee%20eins` öffnen, Knopf `Als Idee` klicken. Toast enthält `Idee gespeichert`, kein Knopf `Rückgängig`, Feld leer, `api('/notes/Ideen.md').content` enthält `Idee eins`, keine Aufgabe dieses Namens. Zweite Idee `Idee zwei` steht darüber. `Anzeigen` führt nach `/notes`.
  - `nur Kürzel`: Bei `#Uni` ist `Als Aufgabe` deaktiviert und `Als Idee` aktiv.
  - `aufgabe per Knopf`: Klick auf `Als Aufgabe` legt die Aufgabe an. Eingabetaste tut das weiterhin (vorhandener Test).
  - `doppelter Tipp`: `dblclick` auf `Als Idee` bei `Doppelt-Idee` → Zeile genau einmal; ebenso `dblclick` auf `Als Aufgabe` → genau eine Aufgabe.
  - `fehler behält text`: `page.route` beantwortet `PUT **/api/notes/Ideen.md` mit 500 → Text bleibt im Feld, `role=alert` sichtbar.
  - `mehrzeiliger link`: `text=erste%0Azweite` → Das Feld enthält `erste zweite`.
  - `weitergetippt`: PUT verzögern, während dessen Text ändern → der neue Text bleibt nach dem Erfolg stehen.
  - `sitzung abgelaufen` (Anmelde-Server aus Aufgabe 1): angemeldet `ctx.clearCookies()`, dann `Später-Idee` ins Feld füllen, `Als Idee` klicken, anmelden → Combobox hat wieder `Später-Idee`. Dasselbe für `Als Aufgabe`.
- [ ] **Step 2:** `make e2e` → die neuen Tests FAIL (Knopf fehlt)
- [ ] **Step 3: Knöpfe bauen.** In `.tk-foot` statt des Hinweises „↵ Anlegen“, Bedingung `quick.trim()`. `Als Aufgabe`: `type="submit"`, `btn btn-primary`, deaktiviert ohne `quickParsed.title`, `<kbd class="key" aria-hidden="true">↵</kbd>`. `Als Idee`: `type="button"`, `btn`. Beide `@mousedown.prevent`. Zeitvorschlag und Tagesleiste bleiben, weiter nur bei vorhandenem Titel. Auf dem Handy mindestens 44 px hoch.
- [ ] **Step 4: Verhalten.**
  - Der Zeitvorschlag meldet nicht mehr ab: `useFreeSlot` ruft `getToday` mit `skipUnauthorizedHandler: true` (neuer Parameter in `getToday`; den Fehler fängt `useFreeSlot` schon). Sonst löst Tippen, Einfügen oder Diktieren bei abgelaufener Sitzung sofort `/today` → 401 → Login aus, bevor ein Knopf getippt ist, und der Text ist weg. Die e2e-Fälle `sitzung abgelaufen` prüfen das mit: erst `ctx.clearCookies()`, dann das Feld füllen.
  - `saveIdea` bekommt als Tag `props.todayString`, nie `toISOString()` (UTC).
  - `setQuick` ersetzt Zeilenumbrüche samt umgebendem Leerraum durch ein Leerzeichen, bevor der Text ins Feld kommt. Ein einzeiliges `<input>` würde sie sonst ersatzlos streichen.
  - `busy = ref(false)` gilt für `addTask` und die neue `addAsIdea(): Promise<void>`; solange `true`, sind beide Knöpfe deaktiviert und weitere Aufrufe tun nichts.
  - Geleert wird nur, wenn `quick` noch dem gespeicherten Stand entspricht.
  - Fehler mit `ApiError.status === 401`: `router.replace({ path: '/login', query: { redirect: captureLink(quick.value) } })`. Das überschreibt die allgemeine Umleitung, die den Text nicht kennt. Andere Fehler: `emit('error', errorMessage(err))`.
  - `TasksView`: bei `idea-saved` `error` leeren und `offer(t('Idee gespeichert'), undefined, () => router.push({ path: '/notes', query: { open: IDEAS_PATH } }))`.
  - `useUndo.offer`: `revert` optional; `undo()` ruft `p?.revert?.()`, `UndoToast` blendet „Rückgängig“ dann aus. (Ein globales Tastenkürzel dafür gibt es nicht; `z` gilt nur bei den Lernkarten.)
  - Ein Kommentar `shortcut:` am 401-Zweig: Löst eine Hintergrundanfrage die Abmeldung vor dem Tipp aus, ist der Text weg; wenn das vorkommt, den Entwurf in `sessionStorage` sichern.
- [ ] **Step 5: Übersetzungen** in `en.ts`: `Als Idee` → `As idea`, `Idee gespeichert` → `Idea saved` (`Als Aufgabe` ist vorhanden).
- [ ] **Step 6:** `pnpm test && pnpm type-check && pnpm lint` → PASS, dann `make e2e` → alle PASS
- [ ] **Step 7: Sichtprüfung:** `pnpm shot --route tasks --size 375x812` und `1280x800` mit Text im Feld (`EVAL` setzt ihn): beide Knöpfe ganz sichtbar, kein seitlicher Überlauf.
- [ ] **Step 8: Zwischenstand:** `git diff --stat`, nicht committen.

### Aufgabe 4: Anleitung für den Kurzbefehl und Abschluss

**Files:**
- Modify: `docs/PI_DEPLOYMENT.md` (neuer Abschnitt `## Schnelles Erfassen vom iPhone` vor `## Erinnerungen (ntfy)`), `.waypoint.json`

- [ ] **Step 1: Abschnitt schreiben.** Schritte im Kurzbefehl: „Nach Eingabe fragen“ (Text) → „URL codieren“ → „URL öffnen“ mit `https://<wg-ip>/tasks?new=1&text=<codierter Text>`. Dazu: dieselbe Adresse wie die Home-Bildschirm-App; VPN muss an sein; der Text kann im Browserverlauf und in Server-Protokollen stehen.
- [ ] **Step 2: Prüfliste für das iPhone in den Abschnitt**, als **noch nicht geprüft** gekennzeichnet: (a) Öffnet der Kurzbefehl Safari oder die App? (b) Wie oft ist eine Anmeldung nötig? (c) Reicht ein Tipp zum Speichern? (d) Kommt `A & B #1 +2 über` vollständig an? Codiert der Kurzbefehl `&`, `#` und `+` nicht, ist die Anleitung zu korrigieren. Dann Mirac berichten lassen; ist die Anmeldung zu lästig, Weg B neu bewerten.
- [ ] **Step 3:** `make check` → Exit 0; `make e2e` → alle PASS
- [ ] **Step 4:** `.waypoint.json`: Aufgabe 85 auf den tatsächlichen Stand setzen (offen bleibt der iPhone-Test). Nicht committen, nicht deployen; beides Mirac anbieten.
