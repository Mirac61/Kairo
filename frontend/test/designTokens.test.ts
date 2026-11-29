// Wächter fürs Design-System: Radien, Schriftgrößen, Farben und Tempo kommen aus den Tokens in design.css.
// node --test test/designTokens.test.ts · TOKENS_PRINT=1 gibt den aktuellen Stand als JSON aus.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

type Rule = 'radius' | 'font-size' | 'hex' | 'duration'

// Dateien, die noch auf Tokens umgestellt werden müssen; jede Aufgabe streicht ihre Einträge.
const PENDING: Record<string, Rule[]> = {
  'calendar.css': ['font-size', 'radius'],
  'components/AssistantPanel.vue': ['font-size', 'radius'],
  'components/ResourceList.vue': ['font-size'],
  'components/SearchPalette.vue': ['font-size'],
  'components/ShortcutHelp.vue': ['font-size'],
  'components/TourGuide.vue': ['duration', 'font-size', 'radius'],
  'design.css': ['duration', 'font-size', 'radius'],
  'features/auth/LoginView.vue': ['font-size'],
  'features/auth/SetupView.vue': ['font-size'],
  'features/calendar/components/CalendarImportNotice.vue': ['font-size'],
  'features/calendar/components/CalendarToolbar.vue': ['font-size'],
  'features/calendar/components/CalendarUnplannedAside.vue': ['font-size', 'radius'],
  'features/calendar/components/EventDialog.vue': ['font-size'],
  'features/cards/components/CardAddDialog.vue': ['font-size', 'radius'],
  'features/cards/components/CardBrowser.vue': ['font-size'],
  'features/cards/components/CardBrowserAside.vue': ['font-size', 'radius'],
  'features/cards/components/CardDeck.vue': ['font-size', 'radius'],
  'features/cards/components/CardFormulaInput.vue': ['font-size'],
  'features/cards/components/cardLearn.css': ['duration', 'font-size', 'radius'],
  'features/goals/components/GoalCard.vue': ['font-size', 'radius'],
  'features/goals/components/GoalEditDialog.vue': ['font-size'],
  'features/habits/components/HabitDetailAside.vue': ['font-size', 'radius'],
  'features/habits/components/HabitEditDialog.vue': ['font-size', 'radius'],
  'features/habits/components/HabitMonthCard.vue': ['font-size', 'radius'],
  'features/habits/components/HabitMonthView.vue': ['font-size'],
  'features/habits/components/HabitVacationDialog.vue': ['font-size', 'radius'],
  'features/habits/components/HabitWeekView.vue': ['font-size', 'radius'],
  'features/habits/components/HabitYearCard.vue': ['duration', 'font-size', 'radius'],
  'features/journal/JournalView.vue': ['font-size', 'radius'],
  'features/journal/components/JournalHeatmap.vue': ['font-size', 'radius'],
  'features/journal/components/JournalOpenTasks.vue': ['font-size'],
  'features/journal/components/journalBook.css': ['font-size', 'radius'],
  'features/journal/components/journalEntryEditor.css': ['font-size', 'radius'],
  'features/notes/components/CodeViewer.vue': ['font-size'],
  'features/notes/components/DrawingEditor.vue': ['font-size'],
  'features/notes/components/FileEditor.vue': ['font-size', 'hex'],
  'features/notes/components/FileEditorBar.vue': ['font-size'],
  'features/notes/components/NoteBacklinks.vue': ['font-size'],
  'features/notes/components/NoteEditor.vue': ['font-size', 'hex', 'radius'],
  'features/notes/components/NoteHistoryDialog.vue': ['font-size', 'radius'],
  'features/notes/components/NoteTree.vue': ['font-size', 'radius'],
  'features/notes/components/PdfOutline.vue': ['font-size'],
  'features/notes/notesView.css': ['font-size'],
  'features/projects/ProjectsView.vue': ['font-size'],
  'features/projects/components/ProjectCreateDialog.vue': ['duration', 'font-size'],
  'features/projects/components/ProjectDetailAside.vue': ['font-size', 'radius'],
  'features/review/ReviewView.vue': ['font-size'],
  'features/review/components/GoalCoverBanner.vue': ['duration', 'font-size', 'hex', 'radius'],
  'features/review/components/GoalDetailModal.vue': ['duration', 'font-size', 'hex', 'radius'],
  'features/review/components/GoalInspectorRail.vue': ['duration', 'font-size'],
  'features/review/components/ReviewGoalsPanel.vue': ['duration', 'font-size', 'radius'],
  'features/review/components/ReviewHabits.vue': ['font-size'],
  'features/review/components/ReviewPlanChart.vue': ['font-size', 'radius'],
  'features/review/components/ReviewProjectTimes.vue': ['font-size'],
  'features/review/components/ReviewStatCards.vue': ['font-size'],
  'features/review/components/ReviewTasksList.vue': ['font-size'],
  'features/review/components/ReviewWeekMetrics.vue': ['duration', 'font-size', 'radius'],
  'features/review/components/ReviewWeeklyRhythm.vue': ['font-size'],
  'features/tasks/TasksView.vue': ['font-size'],
  'features/tasks/components/RitualRingItem.vue': ['duration', 'font-size', 'radius'],
  'features/tasks/components/RitualRingsDock.vue': ['duration', 'font-size', 'radius'],
  'features/tasks/components/TaskEditSheet.vue': ['font-size', 'radius'],
  'features/tasks/components/TaskQuickAdd.vue': ['font-size', 'radius'],
  'features/tasks/components/TaskRow.vue': ['duration'],
  'features/tasks/components/TasksEmptyState.vue': ['font-size', 'radius'],
  'features/tasks/components/TasksKeyboardHelp.vue': ['font-size'],
  'features/tasks/components/TasksToolbar.vue': ['font-size', 'radius'],
  'features/today/TodayView.vue': ['font-size', 'radius'],
  'features/today/components/TodayHeroCard.vue': ['duration', 'font-size', 'radius'],
  'features/today/components/TodayQuickStrip.vue': ['duration', 'font-size', 'radius'],
  'features/today/components/TodayTaskTable.vue': ['font-size', 'radius'],
  'features/trash/TrashView.vue': ['font-size', 'radius'],
  'styles.css': ['font-size'],
}

// Bewusste Ausnahmen, je mit Grund.
const EXCEPTIONS: Record<string, { rules: Rule[]; reason: string }> = {
  'features/settings/settings.css': {
    rules: ['hex'],
    reason: 'Vorschau-Felder für Theme und Paletten zeigen deren feste Farben',
  },
}

const SRC = join(import.meta.dirname, '..', 'src')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return files(p)
    return /\.(vue|css)$/.test(e.name) ? [p] : []
  })
}

// In .vue zählen nur <style>-Blöcke und style="…"-Attribute; Skript und Template-Text sind keine Gestaltung.
function cssOf(path: string): string {
  const text = readFileSync(path, 'utf8')
  if (path.endsWith('.css')) return text
  const styles = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1])
  const inline = [...text.matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1])
  return [...styles, ...inline].join('\n')
}

const decls = (css: string, props: string) =>
  [...css.matchAll(new RegExp(`(?:^|[;{\\s])(?:${props})\\s*:\\s*([^;}]+)`, 'g'))].map((m) =>
    m[1].replace(/!important/, '').trim(),
  )

// Werte an Leerzeichen außerhalb von Klammern trennen: „var(--r-m) var(--r-m) 0 0“ → 4 Teile.
function parts(v: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of v) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

const okRadius = (p: string) =>
  /^(0|50%|inherit|[123]px|var\(--r-[a-z]+(,[^)]*)?\))$/.test(p) || p === '/'
const okSize = (v: string) => !/\d(\.\d+)?px/.test(v)
const okDuration = (v: string) => !/(^|[\s,(])(?!0m?s\b)\d*\.?\d+m?s\b/.test(v)

function violations(path: string): Rule[] {
  const rel = relative(SRC, path)
  const css = cssOf(path)
  const found = new Set<Rule>()
  if (decls(css, 'border-radius|border-[a-z-]+-radius').some((v) => !parts(v).every(okRadius)))
    found.add('radius')
  if (decls(css, 'font-size|font').some((v) => !okSize(v))) found.add('font-size')
  if (decls(css, 'transition|transition-duration').some((v) => !okDuration(v)))
    found.add('duration')
  const hexScope = /^(features|components|views)\//.test(rel) || rel === 'App.vue'
  if (hexScope && /#[0-9a-fA-F]{3,8}\b/.test(css)) found.add('hex')
  return [...found].sort()
}

function scan(): Record<string, Rule[]> {
  const out: Record<string, Rule[]> = {}
  for (const f of files(SRC)) {
    const v = violations(f)
    if (v.length) out[relative(SRC, f)] = v
  }
  return out
}

function unexpected(found: Record<string, Rule[]>) {
  const out: Record<string, Rule[]> = {}
  for (const [f, rules] of Object.entries(found)) {
    const allowed = new Set([...(PENDING[f] ?? []), ...(EXCEPTIONS[f]?.rules ?? [])])
    const bad = rules.filter((r) => !allowed.has(r))
    if (bad.length) out[f] = bad
  }
  return out
}

function stale(found: Record<string, Rule[]>) {
  const out: Record<string, Rule[]> = {}
  for (const [f, rules] of Object.entries(PENDING)) {
    const gone = rules.filter((r) => !found[f]?.includes(r))
    if (gone.length) out[f] = gone
  }
  return out
}

const current = scan()
if (process.env.TOKENS_PRINT) console.log(JSON.stringify(current, null, 2))

test('keine festen Werte außerhalb von PENDING/EXCEPTIONS', () => {
  assert.deepEqual(unexpected(current), {})
})

test('PENDING ist ehrlich: jede gelistete Datei verletzt die Regel noch', () => {
  assert.deepEqual(stale(current), {})
})

test('Prüfregeln erkennen feste Werte', () => {
  assert.ok(parts('var(--r-m) var(--r-m) 0 0').every(okRadius))
  assert.ok(!parts('6px').every(okRadius))
  assert.ok(!parts('999px').every(okRadius))
  assert.ok(parts('var(--r-s, 6px)').every(okRadius))
  assert.ok(!okSize('600 18px/1.35 var(--font-ui)'))
  assert.ok(okSize('var(--fs-m)') && okSize('0.85em'))
  assert.ok(!okDuration('opacity 140ms ease'))
  assert.ok(!okDuration('transform 0.3s ease-out'))
  assert.ok(
    okDuration('opacity var(--dur) var(--ease)') && okDuration('none') && okDuration('all 0s'),
  )
})
