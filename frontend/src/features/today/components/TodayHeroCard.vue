<script setup lang="ts">
import { computed, ref } from 'vue'
import { updateTask, type Goal, type Task } from '@/api/client'
import { useHome } from '@/composables/useHome'
import { findSlot, stopwatch } from '@/lib/dayPlan'
import { dur, hm, shiftDate } from '@/lib/dates'
import { t, tn } from '@/lib/i18n'
import { prefs } from '@/lib/prefs'
import type { HeroKind } from '@/lib/startPage'

const props = defineProps<{
  kind: HeroKind
  heroTask: Task | null
  goal: Goal | null
  candidates: Task[]
  upcoming: Task[]
  doneToday: Task[]
  openToday: Task[]
}>()

const emit = defineEmits<{
  (e: 'setDone', task: Task): void
  (e: 'toggleTimer', task: Task): void
  (e: 'togglePlan', task: Task): void
  (e: 'skipPlan'): void
}>()

const home = useHome()
const {
  today,
  tasksById,
  projectNames,
  nowMin,
  blocks,
  freeGaps,
  runEntry,
  runningTaskId,
  pausedTask,
  runSecs,
  timerLong,
  run,
  offer,
  scheduleAt,
} = home

const current = computed(
  () =>
    (runningTaskId.value ? tasksById.value.get(runningTaskId.value) : undefined) ??
    pausedTask.value,
)

const estimate = (x: Task) => x.estimated_minutes || 30
const estimateLabel = (x: Task) => (x.estimated_minutes ? dur(x.estimated_minutes) : '')
const startOf = (x: Task) => blocks.value.find((b) => b.task?.id === x.id)?.start
const fitGap = (x: Task) => freeGaps.value.find((g) => g.end - g.start >= estimate(x))
// Nur wenn die Aufgabe zum Projekt des Fokus-Ziels gehört.
const goalFor = (x: Task) =>
  props.goal?.project_id && props.goal.project_id === x.project_id ? props.goal.title : ''

const heroFit = computed(() => {
  const x = props.heroTask
  if (!x) return ''
  const at = startOf(x)
  if (at !== undefined) return t('Eingeplant um {time} Uhr.', { time: hm(at) })
  const g = fitGap(x)
  if (!g) return t('Heute ist keine Lücke groß genug.')
  return g.start <= nowMin.value + 5
    ? t('Passt jetzt in deine freie Zeit.')
    : t('Passt in deine freie Lücke um {time} Uhr.', { time: hm(g.start) })
})

const runTitle = computed(
  () =>
    current.value?.title ??
    projectNames.value.get(runEntry.value?.project_id ?? '') ??
    t('Projektzeit'),
)
const runEst = computed(() => (current.value ? estimate(current.value) * 60 : 0))
const runPct = computed(() =>
  runEst.value ? Math.min(100, (runSecs.value / runEst.value) * 100) : 0,
)
const runRest = computed(() => {
  const over = runSecs.value - runEst.value
  return over > 0
    ? t('{n} min über der Schätzung', { n: Math.floor(over / 60) })
    : t('noch {n} min', { n: Math.ceil(-over / 60) })
})

const tracked = computed(() => today.value?.tracked_minutes ?? 0)
const freeMin = computed(() => freeGaps.value.reduce((s, g) => s + g.end - g.start, 0))
const pull = computed(() => props.upcoming[0])
const pullForward = (x: Task) => run(() => updateTask(x.id, { planned_date: today.value!.date }))

const reviewText = computed(() => {
  const [first, ...rest] = props.openToday
  if (!first) return t('Alles abgehakt. Zwei Sätze ins Journal, dann ist der Tag rund.')
  return rest.length
    ? t('„{title}“ ist offen geblieben, dazu {n} weitere.', { title: first.title, n: rest.length })
    : t('„{title}“ ist offen geblieben.', { title: first.title })
})

function moveOpen() {
  const moved = props.openToday.map(({ id, planned_date, planned_start_at }) => ({
    id,
    planned_date,
    planned_start_at,
  }))
  const tomorrow = shiftDate(today.value!.date, 1)
  void run(async () => {
    await Promise.all(
      moved.map((x) => updateTask(x.id, { planned_date: tomorrow, planned_start_at: '' })),
    )
    offer(tn(moved.length, '{n} Aufgabe auf morgen gelegt', '{n} Aufgaben auf morgen gelegt'), () =>
      run(() =>
        Promise.all(
          moved.map((x) =>
            updateTask(x.id, {
              planned_date: x.planned_date ?? '',
              planned_start_at: x.planned_start_at ?? '',
            }),
          ),
        ),
      ),
    )
  })
}

const picks = ref(new Set<string>())
function togglePick(id: string) {
  const s = new Set(picks.value)
  if (s.has(id)) s.delete(id)
  else if (s.size < 3) s.add(id)
  picks.value = s
}

function planDay() {
  const busy = blocks.value.filter((b) => !b.done).map((b) => ({ start: b.start, end: b.end }))
  const from = Math.max(nowMin.value, prefs.dayStart * 60)
  const plan: { task: Task; at: number }[] = []
  for (const x of props.candidates.filter((c) => picks.value.has(c.id))) {
    const slot = findSlot(
      busy.sort((a, b) => a.start - b.start),
      from,
      prefs.dayStart * 60,
      prefs.dayEnd * 60,
      estimate(x),
    )
    if (!slot) continue
    plan.push({ task: x, at: slot.start })
    busy.push({ start: slot.start, end: slot.start + estimate(x) + 15 })
  }
  plan.forEach((p) => scheduleAt(p.task, p.at))
  picks.value = new Set()
}
</script>

<template>
  <section class="st-hero" :aria-label="$t('Jetzt')">
    <template v-if="kind === 'run'">
      <h2 class="st-title">{{ runTitle }}</h2>
      <p class="st-line">
        <b v-if="!runEntry">{{ $t('Pausiert') }}</b>
        <template v-if="current?.project_id">
          <span v-if="!runEntry">·</span>
          <span>{{ projectNames.get(current.project_id) }}</span>
        </template>
      </p>
      <div class="st-clock">{{ stopwatch(runSecs) }}</div>
      <p v-if="timerLong" class="st-line" role="status">
        {{ $t('Der Timer läuft seit über 4 Stunden. Brauchst du ihn noch?') }}
      </p>
      <template v-if="current">
        <div class="st-prog-wrap">
          <div class="st-prog" aria-hidden="true">
            <i :style="{ width: runPct + '%' }"></i>
          </div>
          <div class="st-progt">
            <span>{{
              $t('{n} von {m} min', { n: Math.floor(runSecs / 60), m: estimate(current) })
            }}</span>
            <span>{{ runRest }}</span>
          </div>
        </div>
        <div class="st-acts">
          <button type="button" class="btn btn-primary" @click="emit('setDone', current!)">
            {{ $t('Fertig') }}
          </button>
          <button type="button" class="btn btn-secondary" @click="emit('toggleTimer', current!)">
            {{ runEntry ? $t('Pause') : $t('Fortsetzen') }}<kbd aria-hidden="true">S</kbd>
          </button>
        </div>
      </template>
    </template>

    <template v-else-if="kind === 'plan'">
      <h2 class="st-title">{{ $t('Was soll heute passieren?') }}</h2>
      <p class="st-line">{{ $t('Wähle bis zu drei Aufgaben, Kairo legt sie in die Lücken.') }}</p>
      <div class="st-picks">
        <button
          v-for="x in candidates"
          :key="x.id"
          type="button"
          class="st-pick"
          role="checkbox"
          :aria-checked="picks.has(x.id)"
          @click="togglePick(x.id)"
        >
          <span class="cb" :aria-checked="picks.has(x.id)"></span>
          <span class="st-pick-t">{{ x.title }}</span>
          <span v-if="x.project_id" class="st-pick-meta">
            {{ projectNames.get(x.project_id) }}
          </span>
          <span class="st-pick-meta">{{ estimateLabel(x) }}</span>
        </button>
      </div>
      <div class="st-acts">
        <button type="button" class="btn btn-primary" :disabled="!picks.size" @click="planDay">
          {{ picks.size ? $t('Tag planen · {n}', { n: picks.size }) : $t('Tag planen') }}
        </button>
        <button type="button" class="btn btn-secondary" @click="emit('skipPlan')">
          {{ $t('Ohne Plan beginnen') }}
        </button>
      </div>
    </template>

    <template v-else-if="kind === 'review'">
      <h2 class="st-title">
        {{ $t('{n} erledigt, {time} erfasst', { n: doneToday.length, time: dur(tracked) }) }}
      </h2>
      <p class="st-line">{{ reviewText }}</p>
      <div class="st-acts">
        <RouterLink :to="{ name: 'journal', query: { date: today?.date } }" class="btn btn-primary">
          {{ $t('Journal schreiben') }}
        </RouterLink>
        <button v-if="openToday.length" type="button" class="btn btn-secondary" @click="moveOpen">
          {{ $t('Offenes auf morgen') }}
        </button>
      </div>
    </template>

    <template v-else-if="kind === 'task' && heroTask">
      <h2 class="st-title">{{ heroTask.title }}</h2>
      <p class="st-line">
        {{
          [
            estimateLabel(heroTask),
            projectNames.get(heroTask.project_id ?? ''),
            goalFor(heroTask) && $t('für dein Ziel: {goal}', { goal: goalFor(heroTask) }),
          ]
            .filter(Boolean)
            .join(' · ')
        }}
      </p>
      <p class="st-line quiet">{{ heroFit }}</p>
      <div class="st-acts">
        <button type="button" class="btn btn-primary" @click="emit('toggleTimer', heroTask)">
          {{ $t('Starten') }}<kbd aria-hidden="true">S</kbd>
        </button>
        <button type="button" class="btn btn-secondary" @click="emit('setDone', heroTask)">
          {{ $t('Erledigt') }}
        </button>
        <button type="button" class="btn btn-ghost" @click="emit('togglePlan', heroTask)">
          {{
            startOf(heroTask) !== undefined
              ? $t('Geplant {time}', { time: hm(startOf(heroTask)!) })
              : $t('In Lücke legen')
          }}
          <kbd aria-hidden="true">P</kbd>
        </button>
      </div>
    </template>

    <template v-else>
      <h2 class="st-title">
        {{
          doneToday.length ? $t('Alles erledigt für heute.') : $t('Für heute ist nichts geplant.')
        }}
      </h2>
      <p class="st-line">
        {{
          $t('{n} abgehakt, {time} erfasst, noch {free} frei.', {
            n: doneToday.length,
            time: dur(tracked),
            free: dur(freeMin),
          })
        }}
      </p>
      <div v-if="pull" class="st-acts">
        <button type="button" class="btn btn-secondary" @click="pullForward(pull)">
          {{ $t('„{title}“ vorziehen', { title: pull.title }) }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.st-hero {
  padding: 48px 0 8px;
}
.st-title {
  margin: 0;
  font: 600 var(--fs-hero) / 1.2 var(--font-ui);
  letter-spacing: -0.02em;
  color: var(--tx-primary);
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.st-line {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  margin: 8px 0 0;
  font: 400 var(--fs-l) / 1.55 var(--font-ui);
  color: var(--tx-secondary);
}
.st-line:empty {
  display: none;
}
.st-line b {
  font-weight: 500;
  color: var(--tx-primary);
}
.st-line.quiet {
  margin-top: 4px;
  font-size: var(--fs-base);
  color: var(--tx-muted);
}
.st-clock {
  margin: 16px 0 0;
  font: 500 var(--fs-hero) / 1.2 var(--font-ui);
  color: var(--tx-primary);
  font-variant-numeric: tabular-nums;
}
.st-prog-wrap {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.st-prog {
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--bg-2);
  overflow: hidden;
}
.st-prog i {
  display: block;
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--a-run);
  transition: width var(--dur-fold) var(--ease-fold);
}
.st-progt {
  display: flex;
  justify-content: space-between;
  font: 400 var(--fs-s) / 1 var(--font-ui);
  color: var(--tx-muted);
}
.st-acts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 24px;
}
.st-acts .btn {
  min-height: 40px;
  padding-inline: 16px;
  gap: 12px;
}
kbd {
  font: 400 var(--fs-s) / 1 var(--font-ui);
  opacity: 0.6;
}
/* Auf Touch-Geräten gibt es keine Tasten */
@media (hover: none), (max-width: 699px) {
  kbd {
    display: none;
  }
  .st-acts .btn {
    min-height: 44px;
  }
}
.st-picks {
  display: grid;
  gap: 8px;
  margin: 16px 0 0;
}
.st-pick {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 8px 12px;
  border: 0;
  border-radius: var(--r-m);
  background: var(--bg-2);
  color: var(--tx-primary);
  font: 400 var(--fs-base) / 1.4 var(--font-ui);
  cursor: pointer;
  text-align: left;
}
.st-pick:hover {
  background: var(--bg-hover);
}
.st-pick-t {
  flex: 1;
  min-width: 0;
}
.st-pick-meta {
  color: var(--tx-muted);
  font-size: var(--fs-s);
}
</style>
