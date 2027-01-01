# Ladeanzeigen Implementation Plan

> **For agentic workers:** Inline umsetzen (superpowers:executing-plans), kein Commit ohne Auftrag.

**Goal:** Bei langsamem Netz zeigt jede Seite sofort, dass geladen wird.

**Architecture:** Eine `Skeleton.vue` mit wenigen Formen. Jede Ansicht gibt ihr die eigene Container-Klasse mit. `useLoader` liefert `loaded`; der Router liefert `routing` für den Balken oben.

**Tech Stack:** Vue 3, CSS in `design.css`, node:test + Playwright. Keine neue Abhängigkeit.

**Spec:** docs/superpowers/specs/2026-11-30-ladeanzeigen-design.md

## Global Constraints
- Skeleton hängt an `!loaded`, nie an „lädt gerade“ (Live-Events laden dauernd neu).
- Grundzustand sichtbar; Einblenden nur per `animation ... backwards`, Verzögerung 150 ms.
- Texte über `$t`; „Lädt …“ gibt es schon in `en.ts`.

## Review Focus
- Erstes Laden schlägt fehl: Fehlermeldung statt endlosem Skeleton.
- Reduzierte Bewegung: Platzhalter bleibt sichtbar.
- Live-Event nach dem Laden: kein Flackern.
- Handybreite: kein waagrechtes Scrollen durch Platzhalter.
- Abgebrochener oder umgeleiteter Seitenwechsel: Balken verschwindet.

### Task 1: Bausteine
**Files:** Create `frontend/src/components/Skeleton.vue`; modify `composables/useLoader.ts`, `router/index.ts`, `App.vue`, `design.css`, `index.html`.
**Produces:** `<Skeleton kind="rows|cards|grid|text|week" :count>`; `useLoader().loaded: Ref<boolean>` (in `finally`); `routing: Ref<boolean>` aus `@/router`.

### Task 2: Ansichten
Start (`useHome` reicht `loaded` weiter), Aufgaben, Gewohnheiten, Projekte, Ziele, Papierkorb, Fortschritt, Einstellungen (nur Zeit, Notizen, System), Lernkarten (`loaded` gibt es), Journal (`!pageDate` und kein Fehler), Kalender samt „Ungeplant“ (erster `events`-Aufruf), Notizen (Baum und Editor bis `listNotes` fertig), GitHub-Issues, Datei-Viewer.

### Task 3: Prüfen
**Files:** Modify `frontend/e2e/smoke.test.mjs`.
- [x] Test „verzögerte API“: `/api/habits*` anhalten; `.sk-wrap` sichtbar, `.empty-cta` nicht da; freigeben; `.sk-wrap` weg, `.empty-cta` da.
- [x] Alle Routen mit verzögerter API auf 1280 und 375 px: Skeleton da, kein waagrechtes Scrollen, Bildprobe.
- [x] `pnpm type-check && pnpm test && pnpm build`, dann `make e2e`.
