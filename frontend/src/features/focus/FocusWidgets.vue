<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { createTask, getStudy, taskAction, updateTask, isOpen, type Task } from '@/api/client'
import { useHome } from '@/composables/useHome'
import { isChecking, useUndo } from '@/composables/useUndo'
import { stopwatch } from '@/lib/dayPlan'
import { hm } from '@/lib/dates'
import { nextTopic, shortName, studyModules } from '@/lib/study'
import FocusCard from './FocusCard.vue'
import { cards } from './cards'
import FocusTimer from './FocusTimer.vue'

// Die Widgets auf der Fokus-Seite: Uhr, woran ich sitze, was heute zum Abhaken da ist, was ich lerne.
const {
  today,
  tasksById,
  projectNames,
  projectsById,
  blocks,
  nowMin,
  runEntry,
  runningTaskId,
  pausedTask,
  runSecs,
  run,
  setDone,
  error,
} = useHome()
const { unlock } = useUndo()
const clock = computed(() => hm(nowMin.value).padStart(5, '0'))

const current = computed(
  () =>
    (runningTaskId.value ? tasksById.value.get(runningTaskId.value) : undefined) ??
    pausedTask.value,
)
// Läuft Zeit, deren Aufgabe noch nicht geladen ist, darf keine andere daneben stehen.
const task = computed(
  () => current.value ?? (runEntry.value ? undefined : (today.value?.tasks ?? []).find(isOpen)),
)
const running = computed(() => Boolean(task.value) && task.value!.id === runningTaskId.value)
const project = computed(() => projectNames.value.get(task.value?.project_id ?? ''))
const estimate = computed(() => task.value?.estimated_minutes || 30)
const runPct = computed(() => Math.min(100, (runSecs.value / (estimate.value * 60)) * 100))
const toggleTimer = (x: Task) =>
  run(() => taskAction(x.id, x.id === runningTaskId.value ? 'pause' : 'start'))

// Heute, ohne Überfälliges; Erledigtes bleibt durchgestrichen stehen.
const list = computed(() => {
  const all = (today.value?.tasks ?? []).filter((x) => x.status !== 'CANCELLED')
  return [...all.filter(isOpen), ...all.filter((x) => !isOpen(x))]
})
const openCount = computed(() => list.value.filter(isOpen).length)
const done = (x: Task) => x.status === 'COMPLETED' || isChecking(x.id)
function tick(x: Task) {
  if (x.status === 'COMPLETED') {
    unlock(x.id)
    void run(() => updateTask(x.id, { status: 'PLANNED' }))
  } else setDone(x, 'COMPLETED', run)
}

const draft = ref('')
function add() {
  const title = draft.value.trim()
  if (!title || !today.value) return
  const planned_date = today.value.date
  void run(async () => {
    await createTask({ title, planned_date })
    draft.value = ''
  })
}

// Lernen: je Modul das nächste Thema; heute Gelerntes hakt das Quiz von selbst ab.
const lessons = ref<
  { id: string; module: string; next?: { name: string; path: string }; learned: string[] }[]
>([])
async function loadStudy() {
  const day = today.value?.date
  if (!day) return
  const titles = blocks.value.filter((b) => b.kind === 'event' && b.end > nowMin.value)
  const modules = studyModules(
    [...projectsById.value.values()],
    titles.map((b) => b.title),
    day,
  ).slice(0, 3)
  const loaded = await Promise.all(
    modules.map(async (m) => {
      const s = await getStudy(m.id)
      const next = nextTopic(s, day)
      return {
        id: m.id,
        module: projectNames.value.get(m.id) ?? m.name,
        next: next && { name: shortName(next, s.topics), path: next.path },
        learned: s.topics.filter((x) => x.learned_on === day).map((x) => shortName(x, s.topics)),
      }
    }),
  )
  lessons.value = loaded.filter((x) => x.next || x.learned.length)
}
const reloadStudy = () => void loadStudy().catch(() => {})
watch(today, reloadStudy, { immediate: true })
// Ein Quiz im Hauptfenster meldet kein Live-Ereignis, deshalb ab und zu nachsehen.
const poll = setInterval(reloadStudy, 60_000)
onBeforeUnmount(() => clearInterval(poll))

// Aus dem eigenen Fenster öffnet sich das Thema im Hauptfenster, die Fokus-Seite bleibt stehen.
const router = useRouter()
function study(path: string) {
  const url = router.resolve({ path: '/notes', query: { open: path, quiz: '1' } }).href
  const main = window.name === 'kairo-fokus' ? (window.opener as Window | null) : null
  if (main && !main.closed) {
    main.location.assign(url)
    main.focus()
  } else void router.push(url)
}
</script>

<template>
  <p v-if="error" class="focus-error" role="alert">{{ error }}</p>

  <FocusCard id="clock" :title="$t('Uhr')">
    <p class="focus-clock">{{ clock }}</p>
  </FocusCard>

  <FocusCard id="task" :title="$t('Aufgabe')">
    <section v-if="task || runEntry" class="st-hero" :aria-label="$t('Jetzt')">
      <h2 class="st-title">{{ task?.title ?? $t('Projektzeit') }}</h2>
      <p class="st-line">
        <b v-if="current && !runEntry">{{ $t('Pausiert') }}</b>
        <span v-if="project">{{ project }}</span>
      </p>
      <div v-if="runEntry || current" class="st-clock">{{ stopwatch(runSecs) }}</div>
      <div v-if="current" class="st-prog-wrap">
        <div class="st-prog" aria-hidden="true"><i :style="{ width: runPct + '%' }"></i></div>
        <div class="st-progt">
          <span>{{ $t('{n} von {m} min', { n: Math.floor(runSecs / 60), m: estimate }) }}</span>
        </div>
      </div>
      <div v-if="task" class="st-acts">
        <template v-if="current">
          <button type="button" class="btn btn-primary" @click="tick(task)">
            {{ $t('Fertig') }}
          </button>
          <button type="button" class="btn btn-secondary" @click="toggleTimer(task)">
            {{ running ? $t('Pause') : $t('Fortsetzen') }}
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-primary" @click="toggleTimer(task)">
            {{ $t('Starten') }}
          </button>
          <button type="button" class="btn btn-secondary" @click="tick(task)">
            {{ $t('Erledigt') }}
          </button>
        </template>
      </div>
    </section>
    <template v-else-if="today">
      <p class="st-line">{{ $t('Gerade nichts offen.') }}</p>
      <!-- Sonst steht das Feld doppelt da: „Heute“ hat schon eins. -->
      <form v-if="cards.today.hidden" class="focus-add" @submit.prevent="add">
        <input
          v-model="draft"
          class="input"
          :placeholder="$t('Was nimmst du dir vor?')"
          :aria-label="$t('Was nimmst du dir vor?')"
        />
      </form>
    </template>
  </FocusCard>

  <FocusCard id="timer" :title="$t('Timer')">
    <FocusTimer />
  </FocusCard>

  <FocusCard id="today" :title="$t('Heute')" :count="openCount">
    <ul v-if="list.length" class="start-rows">
      <li
        v-for="x in list"
        :key="x.id"
        class="st-row"
        :class="{ done: done(x), wrap: isOpen(x) && x.id !== task?.id }"
      >
        <button
          type="button"
          class="cb ring"
          role="checkbox"
          :aria-checked="done(x)"
          :aria-label="$t('{title} erledigt', { title: x.title })"
          @click="tick(x)"
        ></button>
        <span class="st-row-t"
          ><span class="t" :title="x.title">{{ x.title }}</span></span
        >
        <span v-if="isOpen(x) && x.id !== task?.id" class="st-row-acts">
          <button
            type="button"
            class="btn btn-secondary"
            :aria-label="$t('{title} starten', { title: x.title })"
            @click="toggleTimer(x)"
          >
            {{ $t('Starten') }}
          </button>
        </span>
      </li>
    </ul>
    <form class="focus-add" @submit.prevent="add">
      <input
        v-model="draft"
        class="input"
        :placeholder="$t('Was nimmst du dir vor?')"
        :aria-label="$t('Was nimmst du dir vor?')"
      />
    </form>
  </FocusCard>

  <FocusCard id="study" :title="$t('Lernen')">
    <p v-if="!lessons.length" class="st-line">{{ $t('Gerade steht kein Thema an.') }}</p>
    <ul v-else class="start-rows">
      <template v-for="l in lessons" :key="l.id">
        <li v-for="name in l.learned" :key="name" class="st-row done">
          <span class="cb ring" role="checkbox" aria-checked="true" aria-disabled="true"></span>
          <span class="st-row-t"
            ><span class="t">{{ name }}</span></span
          >
        </li>
        <li v-if="l.next" class="st-row st-study">
          <span class="st-row-t"
            ><span class="t" :title="l.next.name">{{ l.next.name }}</span></span
          >
          <span class="st-meta">{{ l.module }}</span>
          <button type="button" class="btn btn-secondary" @click="study(l.next.path)">
            {{ $t('Weiterlernen') }}
          </button>
        </li>
      </template>
    </ul>
  </FocusCard>
</template>

<style scoped>
.st-hero,
.st-line,
.start-rows + .focus-add,
.focus-add {
  margin-top: 8px;
}
.st-hero,
.st-hero .st-title,
.st-line:first-child {
  margin-top: 0;
}
.st-hero {
  padding-inline: 0;
}
.st-hero,
.st-line,
.start-rows,
.focus-add {
  margin-inline: 16px;
}
.st-hero .st-line {
  margin-inline: 0;
}
.start-rows {
  margin-block: 0;
}
.start-rows:last-child,
.focus-add:last-child {
  margin-bottom: 16px;
}
/* Die Schrift wächst mit dem Widget. */
.st-hero .st-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  font-size: clamp(var(--fs-base), 7cqi, calc(var(--fs-hero) * 2));
}
.st-hero .st-clock {
  margin: 4px 0;
  font-size: clamp(var(--fs-xl), min(13cqi, 22cqh), calc(var(--fs-hero) * 3));
}
.st-hero {
  padding-bottom: 16px;
}
/* Wird das Widget niedrig, geht erst das Beiwerk, die Knöpfe bleiben. */
@container (max-height: 260px) {
  .st-prog-wrap,
  .st-hero .st-line:not([role]) {
    display: none;
  }
}
@container (max-height: 160px) {
  .st-hero .st-title {
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }
  .st-hero .st-clock {
    margin: 0;
  }
  .st-hero .st-acts {
    margin-top: 0;
  }
  .st-hero {
    padding-bottom: 8px;
  }
}
.focus-clock {
  display: grid;
  place-items: center;
  height: 100%;
  margin: 0;
  color: var(--tx-primary);
  text-shadow: 0 1px 16px var(--bg-0);
  /* „00:00“ ist gut 3,2 Schriftgrößen breit: 28cqi lässt Luft. */
  font: 500 min(28cqi, 80cqh, calc(var(--fs-3xl) * 6)) / 1 var(--font-ui);
  font-variant-numeric: tabular-nums;
}
.focus-card-body > .st-line:first-child,
.st-hero {
  padding-top: 12px;
}
.focus-error {
  position: absolute;
  z-index: 400;
  left: 50%;
  bottom: 16px;
  margin: 0;
  transform: translateX(-50%);
  padding: 8px 16px;
  border: 1px solid var(--br-default);
  border-radius: var(--r-m);
  background: var(--bg-0);
  box-shadow: var(--shadow-pop);
}
</style>
