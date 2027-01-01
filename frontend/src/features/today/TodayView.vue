<script setup lang="ts">
import Skeleton from '@/components/Skeleton.vue'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  api,
  completeHabit,
  dueCards,
  getStudy,
  goalToday,
  isOpen,
  readNote,
  taskAction,
  uncompleteHabit,
  updateTask,
  type Card,
  type Goal,
  type Project,
  type Task,
  type TodayHabit,
} from '@/api/client'
import { provideHome } from '@/composables/useHome'
import { useShortcuts } from '@/composables/useShortcuts'
import { daysAgo, dur, hm, shiftDate, ymd } from '@/lib/dates'
import { locale, t, tn } from '@/lib/i18n'
import { journalPath, parseEntry } from '@/lib/journal'
import { prefs } from '@/lib/prefs'
import { dayWindow, dormantProjects, heroKind, timeLeft } from '@/lib/startPage'
import { store } from '@/lib/storage'
import {
  newRun,
  nextTopic,
  roundQuestions,
  shortName,
  studyModules,
  type QuizRun,
} from '@/lib/study'
import TodayAskBar from './components/TodayAskBar.vue'
import TodayHeroCard from './components/TodayHeroCard.vue'
import TodayLeftovers from './components/TodayLeftovers.vue'
import TodayScene from './components/TodayScene.vue'
import TodayTaskTable from './components/TodayTaskTable.vue'
import './start.css'

// Startseite: oben das eine, was jetzt dran ist, darunter gleich aufgebaute Bereiche.
// Breit und dunkel steht rechts die Szene: die Sonne ist der Tag, ihr Untergang der Feierabend.
const home = provideHome()
const {
  loaded,
  today,
  tasks,
  tasksById,
  projectNames,
  projectsById,
  nowMin,
  error,
  blocks,
  allDay,
  freeGaps,
  runEntry,
  runningTaskId,
  pausedTask,
  run,
  offer,
  setDone,
  scheduleAt,
} = home

const dateParts = computed(() => {
  const now = new Date()
  const part = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale.value, o).format(now)
  return { weekday: part({ weekday: 'long' }), date: part({ day: 'numeric', month: 'long' }) }
})
const freeMin = computed(() => freeGaps.value.reduce((s, g) => s + g.end - g.start, 0))

const dayRange = computed(() =>
  dayWindow(today.value?.work_start ?? 0, today.value?.work_end ?? 0, prefs.dayStart, prefs.dayEnd),
)
const clock = computed(() => hm(nowMin.value).padStart(5, '0'))
const remaining = computed(() => {
  const left = timeLeft(nowMin.value, dayRange.value)
  if (left.kind === 'before') return t('Tag beginnt {time}', { time: hm(left.minutes) })
  if (left.kind === 'after') return t('Feierabend')
  return t('noch {time}', { time: dur(left.minutes) })
})

// Szene nur breit und dunkel; ohne WebGL fällt sie weg und Uhrzeit und Restzeit stehen oben.
const wideQuery = matchMedia('(min-width: 1100px)')
const wide = ref(wideQuery.matches)
const dark = ref(document.documentElement.dataset.theme !== 'light')
const sceneFailed = ref(false)
const showScene = computed(() => wide.value && dark.value && !sceneFailed.value)
const onWide = () => (wide.value = wideQuery.matches)
const themeWatch = new MutationObserver(
  () => (dark.value = document.documentElement.dataset.theme !== 'light'),
)
onMounted(() => {
  wideQuery.addEventListener('change', onWide)
  themeWatch.observe(document.documentElement, { attributeFilter: ['data-theme'] })
})
onUnmounted(() => {
  wideQuery.removeEventListener('change', onWide)
  themeWatch.disconnect()
})
const column = ref<HTMLElement>()

// Aufgaben. Liegengebliebenes steht nicht oben, sondern in „Liegt noch da“.
const overdue = computed(() => (today.value?.overdue ?? []).filter(isOpen))
const todays = computed(() => (today.value?.tasks ?? []).filter(isOpen))
const doneToday = computed(() => (today.value?.tasks ?? []).filter((x) => x.status === 'COMPLETED'))
const dayOf = (x: Task) => x.planned_date || x.due_at?.slice(0, 10) || null

const upcoming = computed(() => {
  const shown = new Set([...overdue.value, ...todays.value].map((x) => x.id))
  return tasks.value
    .filter((x) => isOpen(x) && !x.parent_task_id && !shown.has(x.id))
    .sort((a, b) => (dayOf(a) ?? '~').localeCompare(dayOf(b) ?? '~'))
    .slice(0, 6)
})

const current = computed(
  () =>
    (runningTaskId.value ? tasksById.value.get(runningTaskId.value) : undefined) ??
    pausedTask.value,
)
// Eine von Hand nach oben geholte Aufgabe geht vor, solange sie noch offen ist.
const pinnedId = ref<string | null>(null)
const heroTask = computed(
  () => todays.value.find((x) => x.id === pinnedId.value) ?? todays.value[0] ?? null,
)

const planSkip = ref(store.get('kairo-plan-skip'))
function skipPlan() {
  planSkip.value = today.value?.date ?? ''
  store.set('kairo-plan-skip', planSkip.value)
}
const candidates = computed(() =>
  [...overdue.value, ...todays.value, ...upcoming.value]
    .filter((x) => !x.planned_start_at)
    .slice(0, 4),
)

const kind = computed(() =>
  heroKind({
    running: Boolean(current.value || runEntry.value),
    nowMin: nowMin.value,
    dayEnd: dayRange.value.end,
    planSkipped: planSkip.value === today.value?.date,
    candidates: candidates.value.length,
    hasPlannedBlock: blocks.value.some((b) => b.kind === 'task'),
    hasTask: Boolean(heroTask.value),
  }),
)

const heroId = computed(() =>
  kind.value === 'task' ? heroTask.value?.id : kind.value === 'run' ? current.value?.id : undefined,
)

const toggleTimer = (x: Task) =>
  run(() => taskAction(x.id, runningTaskId.value === x.id ? 'pause' : 'start'))

const fitGap = (x: Task) =>
  freeGaps.value.find((g) => g.end - g.start >= (x.estimated_minutes || 30))

function togglePlan(x: Task, at?: number) {
  if (at === undefined && x.planned_start_at)
    return run(() => updateTask(x.id, { planned_start_at: '' }))
  const start = at ?? fitGap(x)?.start
  if (start === undefined) error.value = t('Heute ist keine Lücke groß genug.')
  else scheduleAt(x, start)
}

const complete = (x: Task) => setDone(x, 'COMPLETED', run)

const later = computed(() => todays.value.filter((x) => x.id !== heroId.value))
const soon = computed(() => upcoming.value.filter((x) => x.id !== heroId.value))
const showSoon = ref(false)
const leftovers = computed(() => overdue.value.filter((x) => x.id !== heroId.value))
const showLeftovers = ref(false)

// Auf einen anderen Tag legen; Rückgängig stellt Tag und Uhrzeit jeder Aufgabe wieder her.
function moveTo(list: Task[], day: string, message: string) {
  const before = list.map(({ id, planned_date, planned_start_at }) => ({
    id,
    planned_date: planned_date ?? '',
    planned_start_at: planned_start_at ?? '',
  }))
  if (!before.length) return
  void run(async () => {
    await Promise.all(
      before.map((x) => updateTask(x.id, { planned_date: day, planned_start_at: '' })),
    )
    offer(message, () =>
      run(() => Promise.all(before.map(({ id, ...values }) => updateTask(id, values)))),
    )
  })
}
const moveToToday = (x: Task) =>
  moveTo([x], today.value!.date, t('„{title}“ auf heute gelegt', { title: x.title }))
const moveToNextWeek = (x: Task) =>
  moveTo(
    [x],
    shiftDate(today.value!.date, 7),
    t('„{title}“ um eine Woche verschoben', { title: x.title }),
  )
const allToToday = () =>
  moveTo(
    leftovers.value,
    today.value!.date,
    t('{n} überfällige auf heute gelegt', { n: leftovers.value.length }),
  )
const letGo = (x: Task) => setDone(x, 'CANCELLED', run)

// Gewohnheiten
const habits = computed(() => today.value?.habits ?? [])
// Nur eben Abgehaktes animiert; schon Erledigtes steht beim Öffnen der Seite still.
const ticked = ref(new Set<string>())
const toggleHabit = (h: TodayHabit) => {
  if (!h.done) ticked.value.add(h.id)
  return run(() =>
    h.done ? uncompleteHabit(h.id, today.value!.date) : completeHabit(h.id, today.value!.date),
  )
}
const habitMeta = (h: TodayHabit) =>
  h.week_progress
    ? `${h.week_progress.done}/${h.week_progress.target}`
    : (h.preferred_time?.slice(0, 5) ?? '')
// Die Wunschzeit ist erreicht und noch offen: jetzt dran, nicht „überfällig“.
function habitIsDue(h: TodayHabit) {
  if (h.done || !h.preferred_time) return false
  const [hours = 0, minutes = 0] = h.preferred_time.split(':').map(Number)
  return nowMin.value >= hours * 60 + minutes
}

// Ziel, Lernkarten, ruhende Projekte: Zusatzdaten, ohne die die Seite genauso funktioniert.
const cards = ref<Card[]>([])
const goal = ref<Goal | null>(null)
const projectStats = ref<{ project_id: string; last_active_at: string }[]>([])

onMounted(() => {
  dueCards().then(
    (cs) => (cards.value = cs),
    () => {},
  )
  goalToday().then(
    (g) => (goal.value = g),
    () => {},
  )
  api<{ project_id: string; last_active_at: string }[]>('/projects/stats').then(
    (s) => (projectStats.value = s),
    () => {},
  )
})

// Lernen: im ersten Modul, in dem noch etwas dran ist, das nächste Thema. Darüber steht schon die erste Frage einer
// kurzen Runde; wer sie beantwortet, ist mittendrin.
const TodayQuestion = defineAsyncComponent(() => import('./components/TodayQuestion.vue'))
const router = useRouter()
const study = ref<{ module: Project; name: string; path: string; run: QuizRun | null } | null>(null)
function answer(module: Project, run: QuizRun, option: string) {
  const state = { run: JSON.stringify({ ...run, answers: [option] }) }
  void router.push({ path: '/study', query: { module: module.id, round: '1' }, state })
}
async function loadStudy() {
  const day = today.value?.date
  if (!day) return
  const titles = blocks.value.filter((b) => b.kind === 'event' && b.end > nowMin.value)
  const modules = studyModules(
    [...projectsById.value.values()],
    titles.map((b) => b.title),
    day,
  )
  for (const module of modules) {
    const s = await getStudy(module.id)
    const next = nextTopic(s, day)
    if (!next) continue
    const questions = roundQuestions(s.topics)
    study.value = {
      module,
      name: shortName(next, s.topics),
      path: next.path,
      run: questions.length ? newRun(questions) : null,
    }
    return
  }
}
watch(loaded, () => void loadStudy().catch(() => {}), { once: true })

const resting = computed(() =>
  dormantProjects<Project>([...projectsById.value.values()], projectStats.value, Date.now()),
)
const sinceLabel = (time: number) => daysAgo(ymd(new Date(time)), ymd(new Date()))

const showDone = ref(false)

// Auswahl per j/k geht durch das, was gerade sichtbar ist.
const ids = computed(() =>
  [
    ...later.value,
    ...(showSoon.value ? soon.value : []),
    ...(showLeftovers.value ? leftovers.value : []),
  ].map((x) => x.id),
)
const sel = ref<string | null>(null)

useShortcuts((e) => {
  const k = e.key.toLowerCase()
  const i = sel.value ? ids.value.indexOf(sel.value) : -1
  const x = i >= 0 ? tasksById.value.get(sel.value!) : undefined
  const hero = current.value ?? heroTask.value

  if (k === 'j' || k === 'arrowdown') {
    sel.value = ids.value[Math.min(ids.value.length - 1, i + 1)] ?? null
  } else if (k === 'k' || k === 'arrowup') {
    sel.value = ids.value[Math.max(0, i - 1)] ?? null
  } else if (k === 'x' && x) {
    // Eine gehaltene Taste darf nicht die ganze Liste abhaken.
    if (e.repeat) return
    sel.value = ids.value[i + 1] ?? ids.value[i - 1] ?? null
    complete(x)
  } else if (k === 's' && (x || hero)) {
    if (e.repeat) return
    void toggleTimer((x ?? hero)!)
  } else if (k === 'p' && (x || heroTask.value)) {
    if (e.repeat) return
    void togglePlan((x ?? heroTask.value)!)
  } else if (k === 'escape' && sel.value) {
    sel.value = null
  } else {
    return
  }
  e.preventDefault()
})

// Vorhaben von gestern (dritte Journal-Frage) als Erinnerung mit Link auf den Eintrag.
const yesterday = ref<{ date: string; intention: string } | null>(null)
watch(
  () => today.value?.date,
  (day) => {
    if (!day) return
    const prev = shiftDate(day, -1)
    readNote(journalPath(prev)).then(
      (n) => {
        const intention = parseEntry(n.content).answers[2]?.trim()
        yesterday.value = intention ? { date: prev, intention } : null
      },
      () => (yesterday.value = null),
    )
  },
  { immediate: true },
)
</script>

<template>
  <div class="start" :class="{ 'has-scene': showScene }">
    <TodayScene
      v-if="showScene && today && column"
      :now-min="nowMin"
      :range="dayRange"
      :column="column"
      :clock="clock"
      :remaining="remaining"
      @fail="sceneFailed = true"
    />

    <div ref="column" class="start-col">
      <h1 class="sr-only">{{ $t('Start') }}</h1>
      <div class="start-date">
        <span
          ><b>{{ dateParts.weekday }}</b
          >, {{ dateParts.date }}</span
        >
        <span v-if="today">
          <template v-if="!showScene">{{ clock }} · {{ remaining }} · </template>
          <template v-if="allDay.length">{{ allDay.map((b) => b.title).join(', ') }} · </template>
          {{ $t('{time} frei', { time: dur(freeMin) }) }}
        </span>
      </div>
      <RouterLink
        v-if="yesterday"
        class="st-journal"
        :to="{ name: 'journal', query: { date: yesterday.date } }"
      >
        <span>{{ $t('Gestern hast du dir vorgenommen:') }}</span>
        <b>{{ yesterday.intention }}</b>
      </RouterLink>
      <div v-if="error" class="badge" role="alert">{{ error }}</div>

      <template v-if="!loaded">
        <Skeleton kind="cards" :count="1" />
        <Skeleton class="start-part" :count="5" />
      </template>

      <!-- Ohne Daten keine Abschnitte: sie sähen sonst leer aus -->
      <template v-else>
        <TodayHeroCard
          v-if="today"
          :kind="kind"
          :hero-task="heroTask"
          :goal="goal"
          :upcoming="upcoming"
          :candidates="candidates"
          :done-today="doneToday"
          :open-today="todays"
          @set-done="complete"
          @toggle-timer="toggleTimer"
          @toggle-plan="togglePlan"
          @skip-plan="skipPlan"
        />

        <section v-if="study" class="start-part">
          <div class="start-ph">
            <h2>
              <RouterLink :to="{ path: '/study', query: { module: study.module.id } }">{{
                $t('Lernen')
              }}</RouterLink>
            </h2>
            <span class="start-count">{{ study.module.name }}</span>
          </div>
          <TodayQuestion
            v-if="study.run"
            :item="study.run.items[0]!"
            @answer="(o) => answer(study!.module, study!.run!, o)"
          />
          <ul class="start-rows">
            <li class="st-row st-study">
              <span class="st-row-t"
                ><span class="t">{{ study.name }}</span></span
              >
              <RouterLink
                class="btn btn-secondary"
                :to="{ path: '/notes', query: { open: study.path, quiz: '1' } }"
                >{{ $t('Weiterlernen') }}</RouterLink
              >
            </li>
          </ul>
        </section>

        <section v-if="blocks.some((b) => b.kind === 'event')" class="start-part">
          <div class="start-ph">
            <h2>
              <RouterLink to="/calendar">{{ $t('Termine') }}</RouterLink>
            </h2>
          </div>
          <ul class="start-rows">
            <li
              v-for="b in blocks.filter((b) => b.kind === 'event' && b.end > nowMin)"
              :key="b.key"
              class="st-row"
            >
              <span class="st-row-t"
                ><span class="t">{{ b.title }}</span></span
              >
              <span class="st-meta st-col-p">{{ b.sub }}</span>
              <span class="st-meta st-num" :class="{ now: b.start <= nowMin }">
                {{ hm(b.start) }}–{{ hm(b.end) }}
              </span>
            </li>
          </ul>
          <p v-if="!blocks.some((b) => b.kind === 'event' && b.end > nowMin)" class="start-note">
            {{ $t('Für heute keine Termine mehr.') }}
          </p>
        </section>

        <TodayTaskTable
          v-model:show-soon="showSoon"
          :tasks="later"
          :upcoming="soon"
          :sel="sel"
          :today-date="today?.date"
          :project-names="projectNames"
          :blocks="blocks"
          :can-pin="kind === 'task'"
          @select="sel = $event"
          @pin="pinnedId = $event.id"
          @set-done="complete"
          @toggle-timer="toggleTimer"
          @toggle-plan="togglePlan"
        />

        <section v-if="habits.length" class="start-part">
          <div class="start-ph">
            <h2>
              <RouterLink to="/habits">{{ $t('Gewohnheiten') }}</RouterLink>
            </h2>
            <span class="start-count">
              {{ $t('{n} von {m}', { n: habits.filter((h) => h.done).length, m: habits.length }) }}
            </span>
          </div>
          <ul class="start-rows">
            <li v-for="h in habits" :key="h.id" class="st-row" :class="{ done: h.done }">
              <button
                type="button"
                class="cb ring"
                :class="{ 'is-on': h.done, 'is-checking': h.done && ticked.has(h.id) }"
                role="checkbox"
                :aria-checked="h.done"
                :aria-label="$t('{title} erledigt', { title: h.name })"
                @click="toggleHabit(h)"
              ></button>
              <span class="st-row-t"
                ><span class="t">{{ h.name }}</span></span
              >
              <span class="st-meta st-num" :class="{ now: habitIsDue(h) }">{{ habitMeta(h) }}</span>
            </li>
          </ul>
        </section>

        <TodayLeftovers
          v-model:open="showLeftovers"
          :tasks="leftovers"
          :sel="sel"
          :project-names="projectNames"
          :today-date="today?.date"
          @select="sel = $event"
          @set-done="complete"
          @today="moveToToday"
          @later="moveToNextWeek"
          @drop="letGo"
          @all-today="allToToday"
        />

        <section v-if="resting.length" class="start-part">
          <div class="start-ph">
            <h2>{{ $t('Ruht') }}</h2>
          </div>
          <ul class="start-rows">
            <li v-for="x in resting" :key="x.project.id" class="st-row">
              <span class="st-row-t"
                ><span class="t">{{ x.project.name }}</span></span
              >
              <span class="st-meta">
                {{ $t('Zeit erfasst {when}', { when: sinceLabel(x.lastActive) }) }}
              </span>
              <RouterLink
                class="btn btn-secondary"
                :to="{ name: 'projects', query: { project: x.project.id } }"
              >
                {{ $t('Stand ansehen') }}
              </RouterLink>
            </li>
          </ul>
        </section>

        <section v-if="goal || cards.length" class="start-part">
          <div class="start-ph">
            <h2>{{ $t('Außerdem') }}</h2>
          </div>
          <ul class="start-rows">
            <li v-if="goal" class="st-row">
              <RouterLink class="st-row-t" to="/goals">
                <span class="t">{{ goal.title }}</span>
              </RouterLink>
              <span class="st-meta st-num">
                {{ goal.progress?.percent ? `${goal.progress.percent} %` : $t('Fokus-Ziel') }}
              </span>
            </li>
            <li v-if="cards.length" class="st-row">
              <RouterLink class="st-row-t" to="/cards">
                <span class="t">{{ $t('Lernkarten') }}</span>
              </RouterLink>
              <span class="st-meta st-num">{{ $t('{n} fällig', { n: cards.length }) }}</span>
            </li>
          </ul>
        </section>

        <div v-if="doneToday.length" class="st-done-section start-part">
          <button
            type="button"
            class="start-toggle"
            :aria-expanded="showDone"
            @click="showDone = !showDone"
          >
            {{ tn(doneToday.length, '{n} heute erledigt', '{n} heute erledigt') }}
          </button>
          <ul v-if="showDone" class="start-rows">
            <li v-for="x in doneToday" :key="x.id" class="st-row done">
              <button
                type="button"
                class="cb ring"
                role="checkbox"
                aria-checked="true"
                :aria-label="$t('Wieder öffnen')"
                :title="$t('Wieder öffnen')"
                @click="run(() => updateTask(x.id, { status: 'PLANNED' }))"
              ></button>
              <span class="st-row-t"
                ><span class="t">{{ x.title }}</span></span
              >
            </li>
          </ul>
        </div>
      </template>

      <TodayAskBar />
    </div>
  </div>
</template>
