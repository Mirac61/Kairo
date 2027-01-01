<script setup lang="ts">
import Skeleton from '@/components/Skeleton.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  api,
  completeHabit,
  createHabit,
  createHabitPause,
  deleteHabit,
  deleteHabitPause,
  getToday,
  listHabitPauses,
  listHabits,
  listProjects,
  restoreHabit,
  uncompleteHabit,
  updateHabit,
  type Habit,
  type HabitPause,
  type Project,
  type TodayHabit,
} from '@/api/client'
import { useLiveEvents } from '@/composables/useLiveEvents'
import { useLoader } from '@/composables/useLoader'
import { useShortcuts } from '@/composables/useShortcuts'
import { useUndo } from '@/composables/useUndo'
import { addDays, weekStart, ymd } from '@/lib/dates'
import { store } from '@/lib/storage'
import { locale, t } from '@/lib/i18n'
import {
  buildHabitCell,
  computeHabit30DayRate,
  computeLongestStreak,
  computeWeekdayRates,
  computeWeekProgress,
  formatHabitRhythm,
  getGridStartDate,
  getUpcomingPauses,
  getWeekdayLabels,
  isHabitPlanned,
  WEEKS_IN_GRAPH,
  type HabitCell,
} from '@/lib/habits'
import SearchField from '@/components/SearchField.vue'
import PageHeader from '@/components/PageHeader.vue'
import IconButton from '@/components/IconButton.vue'
import SegTabs from '@/components/SegTabs.vue'
import HabitEditDialog from './components/HabitEditDialog.vue'
import HabitDetailAside from './components/HabitDetailAside.vue'
import HabitVacationDialog from './components/HabitVacationDialog.vue'
import HabitDayView from './components/HabitDayView.vue'
import HabitMonthView from './components/HabitMonthView.vue'
import HabitYearView from './components/HabitYearView.vue'

const wdLabels = computed(() => getWeekdayLabels(locale.value))

const habits = ref<Habit[]>([])
const todayHabits = ref<TodayHabit[]>([])
const done = ref<Record<string, Set<string>>>({})
const vals = ref<Record<string, Record<string, number | null>>>({})
const pauses = ref<HabitPause[]>([])
const streaks = ref<Record<string, number>>({})
const projects = ref<Project[]>([])

// Dialog State
const isEditDialogOpen = ref(false)
const editingHabit = ref<Habit | null>(null)

// View State
type View = 'day' | 'month' | 'year'
const VIEW_KEY = 'kairo-habits-view'
const view = ref<View>(
  (['day', 'month', 'year'] as const).find((v) => v === store.get(VIEW_KEY)) ?? 'day',
)
watch(view, (v) => store.set(VIEW_KEY, v))

const todayStr = () => ymd(new Date())
const gridStart = () => getGridStartDate()

const dayLabelFmt = computed(
  () =>
    new Intl.DateTimeFormat(locale.value, {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
    }),
)
const dateShortFmt = computed(
  () => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' }),
)
const wdShortFmt = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'short' }))

const { error, loaded, load, run } = useLoader(async () => {
  const currentToday = todayStr()
  const from = ymd(gridStart())

  const [hs, td, rv, ps, pz] = await Promise.all([
    listHabits(),
    getToday(currentToday),
    api<{ habits: { habit_id: string; streak: number }[] }>(
      `/review?from=${currentToday}&to=${currentToday}`,
    ),
    listProjects(),
    listHabitPauses(),
  ])

  projects.value = ps.filter((p) => p.status !== 'ARCHIVED')

  const completions = await Promise.all(
    hs.map((h) =>
      api<{ date: string; value: number | null }[]>(
        `/habits/${h.id}/completions?from=${from}&to=${currentToday}`,
      ),
    ),
  )

  habits.value = hs
  todayHabits.value = td.habits
  streaks.value = Object.fromEntries(rv.habits.map((h) => [h.habit_id, h.streak]))
  pauses.value = pz

  vals.value = Object.fromEntries(
    hs.map((h, i) => [h.id, Object.fromEntries(completions[i]!.map((c) => [c.date, c.value]))]),
  )

  // Mit Zielmenge ist ein Tag erst ab der Menge erledigt; ein Haken ohne Menge zählt voll.
  done.value = Object.fromEntries(
    hs.map((h, i) => [
      h.id,
      new Set(
        completions[i]!.filter(
          (c) => h.target_value == null || c.value == null || c.value >= h.target_value,
        ).map((c) => c.date),
      ),
    ]),
  )
})

const { offer } = useUndo()

function trash(h: Habit) {
  void run(async () => {
    await deleteHabit(h.id)
    offer(t('„{title}“ gelöscht', { title: h.name }), () => run(() => restoreHabit(h.id)))
  })
}

function openNew() {
  editingHabit.value = null
  isEditDialogOpen.value = true
}

function openEdit(h: Habit) {
  editingHabit.value = h
  isEditDialogOpen.value = true
}

function handleSaveHabit({ id, body }: { id?: string; body: Parameters<typeof createHabit>[0] }) {
  void run(async () => {
    if (id) {
      await updateHabit(id, body)
    } else {
      await createHabit(body)
    }
    isEditDialogOpen.value = false
  })
}

function cell(h: Habit, d: Date): HabitCell {
  return buildHabitCell(h, d, done.value[h.id], pauses.value, todayStr(), dayLabelFmt.value)
}

function graph(h: Habit): HabitCell[] {
  return Array.from({ length: WEEKS_IN_GRAPH * 7 }, (_, i) => cell(h, addDays(gridStart(), i)))
}

function toggleCell(h: Habit, c: HabitCell) {
  if (!c.can) return
  void run(() => (c.isDone ? uncompleteHabit(h.id, c.s) : completeHabit(h.id, c.s)))
}

function amount(h: Habit, s: string): number {
  return vals.value[h.id]?.[s] ?? (done.value[h.id]?.has(s) ? (h.target_value ?? 1) : 0)
}

function setAmount(h: Habit, c: HabitCell, v: number) {
  if (!c.can) return
  const had = c.s in (vals.value[h.id] ?? {})
  void run(() =>
    v > 0 ? completeHabit(h.id, c.s, v) : had ? uncompleteHabit(h.id, c.s) : Promise.resolve(),
  )
}

// Pause Management
const isVacationOpen = ref(false)

function handleSaveVacation(payload: { startDate: string; endDate: string }) {
  void run(async () => {
    await createHabitPause({
      habit_id: null,
      start_date: payload.startDate,
      end_date: payload.endDate,
    })
    isVacationOpen.value = false
  })
}

function handleCreatePause(payload: { habit_id: string; start_date: string; end_date: string }) {
  void run(async () => {
    await createHabitPause(payload)
  })
}

function handleDeletePause(pauseId: string) {
  void run(() => deleteHabitPause(pauseId))
}

function toggleSkip(h: Habit, s: string) {
  const p = pauses.value.find((x) => x.habit_id === h.id && x.start_date === s && x.end_date === s)
  void run(() => (p ? deleteHabitPause(p.id) : createHabitPause({ habit_id: h.id, start_date: s })))
}

const vacations = computed(() =>
  getUpcomingPauses(
    pauses.value.filter((p) => !p.habit_id),
    todayStr(),
  ),
)

const due = (h: Habit) => todayHabits.value.find((x) => x.id === h.id)
function toggleToday(h: Habit) {
  const x = due(h)
  if (!x) return
  void run(() => (x.done ? uncompleteHabit(h.id, todayStr()) : completeHabit(h.id, todayStr())))
}

const yearCount = (h: Habit) => done.value[h.id]?.size ?? 0
const habit30DayRate = (h: Habit) =>
  computeHabit30DayRate(h, done.value[h.id], pauses.value, todayStr())

const weekOf = (d: Date) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(d), i))
const getWeekProgress = (h: Habit, days = weekOf(new Date())) =>
  computeWeekProgress(h, done.value[h.id], pauses.value, days)

function dueOn(h: Habit, d: Date) {
  const c = cell(h, d)
  if (!h.active || c.state === 'pre' || c.state === 'off' || (c.state === 'pause' && !c.isDone)) {
    return false
  }
  if (c.isDone || h.frequency_type !== 'TIMES_PER_WEEK') return true
  return getWeekProgress(h, weekOf(d)).done < (h.frequency_config.times ?? 1)
}

// Week grid
const selDay = ref(new Date())
const week = computed(() => weekOf(selDay.value))
const thisWeek = computed(() => ymd(weekStart(selDay.value)) >= ymd(weekStart()))
const weekLabel = computed(() => {
  const startDay = dateShortFmt.value.format(new Date(`${ymd(week.value[0]!)}T12:00:00`))
  const endDay = dateShortFmt.value.format(new Date(`${ymd(week.value[6]!)}T12:00:00`))
  return `${startDay} – ${endDay}`
})

const SLOTS = computed(
  () =>
    [
      [t('Morgens'), '00:00'],
      [t('Mittags'), '12:00'],
      [t('Abends'), '17:00'],
    ] as const,
)

const activeHabits = computed(() => habits.value.filter((h) => h.active))
const search = ref('')
const sorted = computed(() => {
  const q = search.value.trim().toLowerCase()
  return habits.value
    .filter((h) => !q || h.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.active) - Number(a.active))
})

const gridGroups = computed(() => {
  const slots = SLOTS.value
  const hs = [...sorted.value].sort((a, b) =>
    (a.preferred_time ?? '99').localeCompare(b.preferred_time ?? '99'),
  )
  const slot = (h: Habit) => {
    if (!h.active) return t('Inaktiv')
    if (!h.preferred_time) return t('Jederzeit')
    return [...slots].reverse().find(([, from]) => h.preferred_time! >= from)?.[0] ?? t('Jederzeit')
  }
  return [...slots.map(([l]) => l), t('Jederzeit'), t('Inaktiv')]
    .map((label) => ({ label, habits: hs.filter((h) => slot(h) === label) }))
    .filter((g) => g.habits.length)
})

function gridCell(h: Habit, d: Date) {
  const c = cell(h, d)
  const p = h.target_value && !c.isDone ? Math.min(1, amount(h, c.s) / h.target_value) : 0
  const isSoft = h.frequency_type === 'TIMES_PER_WEEK'
  let stateLabel = c.isDone ? t('erledigt') : c.state === 'pause' ? t('ausgesetzt') : t('offen')

  if (!c.isDone && p > 0 && h.target_value) {
    stateLabel = `${amount(h, c.s)}/${h.target_value} ${h.unit || ''} ${t('erledigt')}`.trim()
  } else if (!c.isDone && isSoft && c.state === 'open') {
    stateLabel = `${t('offen')} (${t('flexibel')})`
  }

  return {
    ...c,
    plan: c.state === 'future' && isHabitPlanned(h, d) && (!h.end_date || c.s <= h.end_date),
    p,
    label: `${dayLabelFmt.value.format(d)}: ${stateLabel}`,
  }
}

const todayCell = (h: Habit) => cell(h, new Date())
const streakAtRisk = (h: Habit) => (streaks.value[h.id] ?? 0) > 0 && !!due(h) && !due(h)?.done

function dayRate(d: Date): number | null {
  if (ymd(d) > todayStr()) return null
  const cs = activeHabits.value
    .map((h) => cell(h, d))
    .filter((c) => c.state === 'done' || c.state === 'open')
  return cs.length ? cs.filter((c) => c.isDone).length / cs.length : null
}

const weekRates = computed(() => week.value.map(dayRate))

const trend = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const days = weekOf(addDays(new Date(), (i - 11) * 7))
    const rs = days.map(dayRate).filter((r): r is number => r !== null)
    return {
      s: ymd(days[0]!),
      cur: i === 11,
      pct: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 100) : null,
    }
  }),
)

const todayDue = computed(() => activeHabits.value.filter((h) => dueOn(h, new Date())))
const todayDone = computed(() => todayDue.value.filter((h) => todayCell(h).isDone).length)

function meta(h: Habit): string {
  const sub =
    h.frequency_type === 'TIMES_PER_WEEK'
      ? t('{done}/{target} diese Woche', getWeekProgress(h, week.value))
      : formatHabitRhythm(h, wdLabels.value)
  return [h.preferred_time, sub].filter(Boolean).join(' · ')
}

const longest = (h: Habit) => computeLongestStreak(graph(h), streaks.value[h.id] ?? 0)
const wdRate = (h: Habit) => computeWeekdayRates(graph(h))

// Selection / Detail
const focusId = ref<string | null>(null)
const focus = computed(() => habits.value.find((h) => h.id === focusId.value) ?? null)
function pick(h: Habit) {
  focusId.value = focusId.value === h.id ? null : h.id
}

useShortcuts((e) => {
  if (isEditDialogOpen.value) return
  if (e.key === 'n') {
    openNew()
  } else if (view.value !== 'day') {
    return
  } else if (e.key === 'j' || e.key === 'k') {
    const list = gridGroups.value.flatMap((g) => g.habits)
    const i = list.findIndex((h) => h.id === focus.value?.id)
    const next = list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'j' ? 1 : -1)))]
    if (next) focusId.value = next.id
  } else if (e.key === 'x' && focus.value) {
    void toggleCell(focus.value, todayCell(focus.value))
  } else if (e.key === 'Escape' && focus.value) {
    focusId.value = null
  } else if (e.key === 'ArrowLeft') {
    selDay.value = addDays(selDay.value, -7)
  } else if (e.key === 'ArrowRight' && !thisWeek.value) {
    selDay.value = addDays(selDay.value, 7)
  } else {
    return
  }
  e.preventDefault()
})

// ⌘K öffnet eine Gewohnheit über ?habit=<id> in der Tagesansicht.
const route = useRoute()
function focusFromRoute() {
  const id = route.query.habit
  if (typeof id !== 'string' || !habits.value.some((h) => h.id === id)) return
  view.value = 'day'
  focusId.value = id
}
watch(() => route.query.habit, focusFromRoute)

onMounted(() => load().then(focusFromRoute))
useLiveEvents(load)
</script>

<template>
  <div class="view-inner" :class="{ 'hab-split': view === 'day' && focus }">
    <div class="hab-main">
      <div v-if="error" class="badge" role="alert">{{ error }}</div>

      <PageHeader :title="$t('Gewohnheiten')">
        <SegTabs
          v-model="view"
          :label="$t('Ansicht')"
          :options="[
            { value: 'day', label: $t('Woche') },
            { value: 'month', label: $t('Monat') },
            { value: 'year', label: $t('Jahr') },
          ]"
        />
        <template #actions>
          <IconButton
            icon="sun"
            :label="$t('Urlaub')"
            :aria-expanded="isVacationOpen"
            @click="isVacationOpen = !isVacationOpen"
          />
          <SearchField v-model="search" :label="$t('Gewohnheiten durchsuchen')" />
          <IconButton icon="plus" :label="$t('Neue Gewohnheit')" shortcut="N" @click="openNew" />
        </template>
      </PageHeader>

      <HabitVacationDialog
        :open="isVacationOpen"
        :vacations="vacations"
        :date-short-fmt="dateShortFmt"
        :today-str="todayStr()"
        @close="isVacationOpen = false"
        @save="handleSaveVacation"
        @delete-pause="handleDeletePause"
      />

      <Skeleton v-if="!loaded" kind="grid" :count="5" />
      <div v-else-if="!habits.length" class="empty-cta">
        <p class="v-sub">
          {{
            $t('Noch keine Gewohnheiten. Klein anfangen hilft, etwa zehn Minuten Lesen am Morgen.')
          }}
        </p>
        <button class="btn" type="button" @click="openNew">
          {{ $t('Erste Gewohnheit anlegen') }}
        </button>
      </div>
      <div v-else-if="!sorted.length" class="v-sub">
        {{ $t('Keine Treffer für „{q}“.', { q: search }) }}
      </div>

      <!-- Jahresansicht (Beitragsgraph) -->
      <HabitYearView
        v-else-if="view === 'year'"
        :habits="sorted"
        :streaks="streaks"
        :rate30="habit30DayRate"
        :year-count="yearCount"
        :due="due"
        :graph="graph"
        :wd-labels="wdLabels"
        @toggle-today="toggleToday"
        @toggle-cell="toggleCell"
        @edit="openEdit"
        @toggle-active="(h) => run(() => updateHabit(h.id, { active: !h.active }))"
        @trash="trash"
      />

      <!-- Wochenansicht -->
      <HabitDayView
        v-else-if="view === 'day'"
        :week-label="weekLabel"
        :this-week="thisWeek"
        :today-due-count="todayDue.length"
        :today-done-count="todayDone"
        :week="week"
        :today-str="todayStr()"
        :wd-short-fmt="wdShortFmt"
        :grid-groups="gridGroups"
        :active-habits="activeHabits"
        :focus="focus"
        :streaks="streaks"
        :streak-at-risk="streakAtRisk"
        :meta="meta"
        :grid-cell="gridCell"
        :week-rates="weekRates"
        :trend="trend"
        :date-short-fmt="dateShortFmt"
        @prev-week="selDay = addDays(selDay, -7)"
        @next-week="selDay = addDays(selDay, 7)"
        @this-week-click="selDay = new Date()"
        @pick="pick"
        @toggle-cell="toggleCell"
        @open-new="openNew"
      />

      <!-- Monatsansicht -->
      <HabitMonthView
        v-else
        :habits="sorted"
        :cell="cell"
        :wd-labels="wdLabels"
        @toggle-cell="toggleCell"
      />
    </div>

    <!-- Detailansicht rechts in der Wochenansicht -->
    <HabitDetailAside
      v-if="view === 'day' && focus"
      :habit="focus"
      :streak="streaks[focus.id] ?? 0"
      :longest-streak="longest(focus)"
      :rate30-days="habit30DayRate(focus)"
      :year-count="yearCount(focus)"
      :done-dates="done[focus.id]"
      :values="vals[focus.id]"
      :pauses="pauses"
      :projects="projects"
      :weekday-rates="wdRate(focus)"
      @close="focusId = null"
      @edit="openEdit"
      @trash="
        (h) => {
          focusId = null
          trash(h)
        }
      "
      @toggle-active="(h) => run(() => updateHabit(h.id, { active: !h.active }))"
      @toggle-cell="toggleCell"
      @set-amount="setAmount"
      @toggle-skip="toggleSkip"
      @create-pause="handleCreatePause"
      @delete-pause="handleDeletePause"
    />

    <!-- Erstellen/Bearbeiten Dialog -->
    <HabitEditDialog
      :open="isEditDialogOpen"
      :habit="editingHabit"
      :projects="projects"
      @close="isEditDialogOpen = false"
      @save="handleSaveHabit"
    />
  </div>
</template>

<style scoped>
.spacer {
  flex: 1;
}

@media (min-width: 1001px) {
  .view-inner.hab-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    max-width: none;
    padding: 0;
  }
  .hab-split .hab-main {
    min-width: 0;
    padding: 32px 40px 64px 32px;
  }
  .hab-split :deep(.hab-aside) {
    position: sticky;
    top: 0;
    align-self: start;
    height: var(--view-h);
  }
}
</style>
