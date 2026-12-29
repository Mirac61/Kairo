<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  checkStudyAnswer,
  createCard,
  errorMessage,
  finishStudyQuiz,
  type Card,
  type StudyQuestion,
  type StudyTopic,
} from '@/api/client'
import { askJarvis } from '@/composables/useJarvis'
import CardText from '@/features/cards/components/CardText.vue'
import { daysAgo, ymd } from '@/lib/dates'
import { hasMath } from '@/lib/math'
import { store } from '@/lib/storage'
import StudyFigure from './StudyFigure.vue'
import {
  advance,
  explainPrompt,
  isRight,
  isTask,
  newRun,
  parseRun,
  plain,
  quizKey,
  wrongFirst,
  type QuizItem,
  type QuizRun,
} from '@/lib/study'

// Das Quiz als eigene Seite unter „Lernen“, ohne die Unterlagen daneben: Fragen, Aufgaben, dann Ergebnis und Fehler.
// Es arbeitet auf einer Kopie der Fragen, damit ein Neuladen im Hintergrund es nicht unterbricht.
const props = defineProps<{
  topic?: StudyTopic // fehlt bei der kurzen Runde: Die wird weder gewertet noch gemerkt
  questions: StudyQuestion[]
  name: string // kurzer Name ohne den Anfang, den alle Dateien teilen
  module: { id: string; name: string }
  jarvis: boolean
  deck: string
  cards: Card[]
  next?: { path: string; name: string } // damit geht es nach dem Quiz weiter
}>()
const emit = defineEmits<{ changed: []; again: [] }>()

const busy = ref(false)
const error = ref('')
const key = props.topic && quizKey(props.topic.id)
const run = ref<QuizRun>(
  parseRun(key ? store.get(key) : null, props.questions) ?? newRun(props.questions),
)
const shown = ref(run.value.answers[run.value.at] !== undefined) // Antworten aufgedeckt
const root = ref<HTMLElement>()

const at = computed(() => run.value.at)
const item = computed(() => run.value.items[at.value])
const chosen = computed(() => run.value.answers[at.value])
const wrong = computed(() => wrongFirst(run.value))
const task = computed(() => !!item.value && isTask(item.value.q))
const mark = computed(() => run.value.marks[at.value])
const right = computed(() => !!item.value && isRight(run.value, at.value))
// Beantwortet und bewertet: Dann geht es weiter.
const settled = computed(() => chosen.value !== undefined && (!task.value || !!mark.value))
const last = computed(() => at.value === run.value.items.length - 1 && right.value)

// Der Stand liegt im Browser, auch das Ergebnis: Es bleibt nach Neuladen oder Zurück stehen, bis man neu startet.
if (key) watch(run, (r) => store.set(key, JSON.stringify(r)), { deep: true })

async function act(fn: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = errorMessage(e)
  }
  busy.value = false
}

// Der angeklickte Knopf verschwindet beim Weiterschalten; ohne das stünde der Fokus wieder am Seitenanfang.
// Bei Aufgaben geht es gleich ins Feld, außer am Handy: Dort verdeckte die Tastatur die Aufgabe.
const focusStep = () =>
  nextTick(() => {
    const typing = matchMedia('(pointer: fine)').matches && field.value
    ;(typing || root.value?.querySelector<HTMLElement>('[data-focus]'))?.focus()
  })

onMounted(focusStep)

function reveal() {
  shown.value = true
  void nextTick(() => root.value?.querySelector<HTMLElement>('.st-options')?.focus())
}

// Zeichen, die auf der Tastatur fehlen; nur bei Aufgaben, in denen Formeln vorkommen.
const signs = computed(() =>
  item.value && hasMath(item.value.q.question + item.value.q.correct)
    ? ['O()', '²', '√', '·', '≤', '≥', '→', '∈', '∞']
    : [],
)
const field = ref<HTMLTextAreaElement>()
function insert(x: string) {
  const el = field.value
  if (!el) return
  el.focus()
  document.execCommand('insertText', false, x) // hält ⌘Z am Leben, anders als value = …
  if (x.endsWith('()')) el.setSelectionRange(el.selectionEnd - 1, el.selectionEnd - 1)
}

// Ein Abschnitt je Frage des ersten Durchgangs; Wiederholungen ändern daran nichts, denn sie zählen nicht.
const steps = computed(() =>
  run.value.items.slice(0, run.value.first).map((x, i) => ({
    task: isTask(x.q),
    state:
      !run.value.done && i === at.value
        ? 'now'
        : i < at.value || run.value.done
          ? isRight(run.value, i)
            ? 'right'
            : 'wrong'
          : '',
  })),
)
const score = computed(() => {
  const count = (kind: boolean) => {
    const xs = steps.value.filter((x) => x.task === kind)
    return { n: xs.filter((x) => x.state === 'right').length, m: xs.length }
  }
  const n = run.value.first - wrong.value.length
  return {
    n,
    percent: Math.floor((100 * n) / run.value.first),
    questions: count(false),
    tasks: count(true),
  }
})
const file = computed(
  () => props.topic && { path: '/notes', query: { open: props.topic.path, quiz: '1' } },
)

const checking = ref(false)
// Jarvis bewertet. Geht das nicht, steht die Musterlösung trotzdem da und man bewertet selbst.
async function submit() {
  const r = run.value
  const [i, answer] = [r.at, r.draft.trim()]
  if (!answer || checking.value || chosen.value !== undefined) return
  error.value = ''
  const q = r.items[i]!.q
  // Ein genau getroffener Begriff braucht Jarvis nicht.
  if (q.page && plain(answer) === plain(q.correct)) r.marks[i] = { right: true, feedback: '' }
  else if (props.jarvis && props.topic) {
    checking.value = true
    try {
      r.marks[i] = await checkStudyAnswer(props.topic.id, r.items[i]!.q.question, answer)
    } catch (e) {
      error.value = errorMessage(e)
    }
    checking.value = false
  }
  r.answers[i] = answer
  void nextTick(() => root.value?.querySelector<HTMLElement>('.st-explain')?.focus())
}
function giveUp() {
  run.value.marks[at.value] = { right: false, feedback: '' }
  run.value.answers[at.value] = run.value.draft.trim()
}
const judge = (ok: boolean) =>
  (run.value.marks[at.value] = { right: ok, feedback: mark.value?.feedback ?? '' })

function goOn() {
  error.value = ''
  advance(run.value)
  shown.value = false
  void focusStep()
  // Gewertet wird schon nach dem ersten Durchgang; hat das nicht geklappt, am Ende noch einmal.
  if (!run.value.due && (run.value.at === run.value.first || run.value.done)) void save()
}

async function save() {
  const topic = props.topic
  if (!topic) return
  await act(async () => {
    const r = run.value
    r.due = (await finishStudyQuiz(topic.id, r.first - wrong.value.length, r.first)).due
    emit('changed')
  })
}

// Gleiche Frage = gleiche Karte, darum entsteht sie nur einmal.
const added = ref(new Set<string>())
const isCard = (q: StudyQuestion) =>
  added.value.has(q.question) || props.cards.some((c) => c.question === q.question)
const newCards = computed(() =>
  run.value.items
    .slice(0, run.value.first)
    .map((x) => x.q)
    .filter((q) => !isCard(q)),
)
const addCards = (qs: StudyQuestion[]) =>
  act(async () => {
    for (const q of qs) {
      if (isCard(q)) continue
      const answer = `${q.correct}\n\n${q.explanation}`
      await createCard({ deck: props.deck, question: q.question, answer })
      added.value.add(q.question)
    }
    emit('changed')
  })

const explain = (x: { q: QuizItem['q']; chosen: string }) =>
  askJarvis(explainPrompt(props.topic ? props.name : props.module.name, x.q, x.chosen))
</script>

<template>
  <article ref="root" class="st">
    <header class="st-top">
      <RouterLink class="col-link st-back" :to="{ path: '/study', query: { module: module.id } }">
        <svg class="ic" aria-hidden="true"><use href="#i-left" /></svg>
        <span>{{ module.name }}</span>
      </RouterLink>
      <h1 class="st-title">{{ name }}</h1>
    </header>
    <div
      class="st-steps"
      role="progressbar"
      :aria-label="$t('Fortschritt')"
      aria-valuemin="0"
      :aria-valuemax="run.first"
      :aria-valuenow="run.done ? run.first : Math.min(at, run.first)"
    >
      <i
        v-for="(x, i) in steps"
        :key="i"
        :class="[x.state, { gap: x.task && i > 0 && !steps[i - 1]?.task }]"
      />
    </div>
    <p v-if="error" class="st-err" role="alert">{{ error }}</p>

    <section v-if="!run.done && item" class="st-body">
      <p class="st-count" tabindex="-1" data-focus>
        {{
          at >= run.first
            ? $t('Fehler wiederholen · noch {n}', { n: run.items.length - at })
            : task
              ? $t('Aufgabe {n} von {m}', { n: at + 1, m: run.first })
              : $t('Frage {n} von {m}', { n: at + 1, m: run.first })
        }}
      </p>
      <CardText :key="at" class="st-q" :class="{ task }" :text="item.q.question" />
      <StudyFigure
        v-if="topic && item.q.page"
        :key="`p${at}`"
        :path="topic.path"
        :page="item.q.page"
        :label="item.q.correct"
        :covered="chosen === undefined"
      />
      <form v-if="task && chosen === undefined" class="st-task" @submit.prevent="submit">
        <div class="st-write">
          <textarea
            ref="field"
            v-model="run.draft"
            :class="{ code: item.q.correct.includes('```') }"
            rows="2"
            maxlength="6000"
            :aria-label="$t('Deine Lösung')"
            :placeholder="$t('Deine Lösung …')"
            :readonly="checking"
            @keydown.meta.enter.prevent="submit"
            @keydown.ctrl.enter.prevent="submit"
          />
          <div class="st-write-bar">
            <div class="st-signs">
              <!-- mousedown.prevent: Fokus und Handy-Tastatur bleiben im Feld -->
              <button
                v-for="x in signs"
                :key="x"
                type="button"
                :disabled="checking"
                :aria-label="$t('{x} einfügen', { x })"
                @mousedown.prevent
                @click="insert(x)"
              >
                {{ x }}
              </button>
            </div>
            <button
              type="submit"
              class="btn btn-primary"
              :aria-label="$t('Lösung prüfen')"
              :disabled="checking || !run.draft.trim()"
            >
              {{ checking ? $t('Jarvis prüft …') : $t('Prüfen') }}
            </button>
          </div>
        </div>
        <button type="button" class="btn btn-ghost st-skip" :disabled="checking" @click="giveUp">
          {{ $t('Weiß ich nicht') }}
        </button>
      </form>
      <div v-else-if="task" class="st-own">
        <span class="lbl">{{ $t('Deine Lösung') }}</span>
        <p>{{ chosen || $t('Keine Antwort') }}</p>
      </div>
      <template v-else-if="!shown">
        <p class="st-hint">{{ $t('Überleg dir erst selbst eine Antwort.') }}</p>
        <button type="button" class="btn btn-primary" @click="reveal">
          {{ $t('Antworten zeigen') }}
        </button>
      </template>
      <div v-else class="st-options" role="group" :aria-label="$t('Antworten')" tabindex="-1">
        <button
          v-for="o in item.options"
          :key="`${at}-${o}`"
          type="button"
          class="st-option"
          :class="{
            right: chosen !== undefined && o === item.q.correct,
            wrong: chosen === o && o !== item.q.correct,
          }"
          :disabled="chosen !== undefined"
          @click="run.answers[at] = o"
        >
          <CardText :text="o" />
          <svg v-if="chosen !== undefined && o === item.q.correct" class="ic">
            <use href="#i-check" />
          </svg>
          <svg v-else-if="chosen === o" class="ic"><use href="#i-x" /></svg>
        </button>
      </div>
      <div v-if="chosen !== undefined" class="st-explain" role="status" tabindex="-1">
        <b v-if="settled">{{ right ? $t('Richtig.') : $t('Nicht ganz.') }}</b>
        <b v-else>{{ $t('Vergleich selbst: Stimmt deine Lösung?') }}</b>
        <CardText v-if="mark?.feedback" :key="`f${at}`" :text="mark.feedback" />
        <template v-if="task">
          <h3 class="st-h">{{ $t('Musterlösung') }}</h3>
          <CardText :key="`s${at}`" :text="item.q.correct" />
        </template>
        <CardText :key="at" :text="item.q.explanation" />
        <div v-if="!settled" class="st-actions">
          <button type="button" class="btn btn-secondary" @click="judge(true)">
            {{ $t('Ja, stimmt') }}
          </button>
          <button type="button" class="btn btn-secondary" @click="judge(false)">
            {{ $t('Nein, noch nicht') }}
          </button>
        </div>
        <div v-else class="st-actions">
          <button type="button" class="btn btn-primary" @click="goOn">
            {{ last ? $t('Quiz beenden') : $t('Nächste Frage') }}
          </button>
          <button
            v-if="jarvis && !right"
            type="button"
            class="btn btn-secondary"
            @click="explain({ q: item.q, chosen })"
          >
            {{ $t('Jarvis erklären lassen') }}
          </button>
          <button v-if="task && chosen" type="button" class="btn btn-ghost" @click="judge(!right)">
            {{ right ? $t('Doch als falsch werten') : $t('Doch als richtig werten') }}
          </button>
        </div>
      </div>
    </section>

    <section v-else class="st-body">
      <p class="st-score" tabindex="-1" data-focus>
        {{ $t('{n} von {m} richtig', { n: score.n, m: run.first }) }}
      </p>
      <p v-if="topic" class="st-hint">
        <b>{{
          score.percent >= 60
            ? $t('Bestanden mit {n} %.', { n: score.percent })
            : $t('{n} %. Zum Bestehen brauchst du 60 %.', { n: score.percent })
        }}</b>
        <template v-if="run.due">
          {{
            ' ' +
            $t('Dran ist das Thema wieder {when}.', { when: daysAgo(run.due, ymd(new Date())) })
          }}
        </template>
      </p>
      <p v-if="score.questions.m && score.tasks.m" class="st-hint">
        {{ $t('Fragen: {n} von {m}', score.questions) }} ·
        {{ $t('Aufgaben: {n} von {m}', score.tasks) }}
      </p>
      <button v-if="topic && !run.due && !busy" type="button" class="btn btn-primary" @click="save">
        {{ $t('Ergebnis speichern') }}
      </button>
      <div class="st-actions">
        <RouterLink
          v-if="next"
          class="btn btn-primary st-next"
          :to="{ path: '/notes', query: { open: next.path, quiz: '1' } }"
          >{{ $t('Nächstes Thema: {name}', { name: next.name }) }}</RouterLink
        >
        <RouterLink
          v-else
          class="btn btn-primary"
          :to="{ path: '/study', query: { module: module.id } }"
          >{{ $t('Zurück zu den Themen') }}</RouterLink
        >
        <RouterLink v-if="file" class="btn btn-ghost" :to="file">{{
          $t('Überblick nochmal lesen')
        }}</RouterLink>
        <button v-else type="button" class="btn btn-secondary" @click="emit('again')">
          {{ $t('Noch eine Runde') }}
        </button>
        <button
          v-if="newCards.length"
          type="button"
          class="btn btn-ghost"
          :disabled="busy"
          @click="addCards(newCards)"
        >
          {{ $t('Alle Fragen als Lernkarten ({n})', { n: newCards.length }) }}
        </button>
      </div>
      <template v-if="wrong.length">
        <h3 class="st-h">{{ $t('Das solltest du dir noch ansehen') }}</h3>
        <div v-for="x in wrong" :key="x.q.question" class="st-explain">
          <CardText class="st-q" :text="x.q.question" />
          <CardText :text="x.q.correct" />
          <CardText class="st-hint" :text="x.q.explanation" />
          <div class="st-actions">
            <button v-if="jarvis" type="button" class="btn btn-secondary" @click="explain(x)">
              {{ $t('Jarvis erklären lassen') }}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              :disabled="busy || isCard(x.q)"
              @click="addCards([x.q])"
            >
              {{ isCard(x.q) ? $t('In den Lernkarten') : $t('Als Lernkarte') }}
            </button>
          </div>
        </div>
      </template>
    </section>
  </article>
</template>

<style scoped>
.st-top {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 48px;
}
.st-back {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--tx-secondary);
  text-decoration: none;
}
.st-title {
  min-width: 0;
  margin: 0;
  font: 600 var(--fs-base)/1.3 var(--font-ui);
  overflow-wrap: anywhere;
}
.st-steps {
  display: flex;
  gap: 3px;
  margin: 4px 0 0;
}
.st-steps i {
  flex: 1;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--bg-3);
}
/* Ab hier Aufgaben statt Fragen */
.st-steps .gap {
  margin-left: 8px;
}
.st-steps .now {
  background: var(--a-blue-hi);
}
.st-steps .right {
  background: var(--p-green);
}
.st-steps .wrong {
  background: var(--p-red);
}
.st-body {
  max-width: 720px;
  margin: 0 auto;
  padding: 48px 0;
}
.st-count {
  margin: 0 0 12px;
  color: var(--tx-muted);
  font-size: var(--fs-m);
}
.st-hint {
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
.st-err {
  color: var(--p-red);
}
.st-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.st-actions a {
  text-decoration: none;
}
.st-next {
  height: auto;
  min-height: 34px;
  line-height: 1.3;
  padding-block: 8px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.st-q {
  margin-bottom: 24px;
  font-size: var(--fs-xl);
  font-weight: 600;
  line-height: 1.4;
}
.st-write {
  border: 1px solid var(--br-default);
  border-radius: var(--r-l);
  background: var(--bg-card);
  transition: border-color var(--dur) var(--ease);
}
.st-write:focus-within {
  border-color: var(--br-strong);
}
.st-write textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  /* wächst mit dem Text; wo das fehlt, bleiben zwei Zeilen mit Scrollbalken */
  field-sizing: content;
  min-height: 64px;
  max-height: 50vh;
  padding: 14px 14px 6px;
  border: 0;
  outline: none;
  resize: none;
  background: none;
  color: var(--tx-primary);
  font: 400 var(--fs-l)/1.5 var(--font-ui);
}
.st-write textarea.code {
  font: 400 var(--fs-base)/1.6 var(--font-mono);
}
.st-write textarea::placeholder {
  color: var(--tx-muted);
}
.st-write-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 8px;
}
.st-signs {
  flex: 1;
  min-width: 0;
  display: flex;
  overflow-x: auto;
  scrollbar-width: none;
}
.st-signs button {
  flex: none;
  min-width: 26px;
  height: 32px;
  padding: 0 5px;
  border-radius: var(--r-s);
  color: var(--tx-muted);
  font: 400 var(--fs-base)/1 var(--font-ui);
}
.st-signs button:hover {
  background: var(--bg-2);
  color: var(--tx-primary);
}
.st-skip {
  margin-top: 8px;
  color: var(--tx-muted);
}
.st-own {
  padding: 12px 14px;
  border-radius: var(--r-l);
  background: var(--bg-2);
}
.st-own p {
  margin: 8px 0 0;
  font: 400 var(--fs-base)/1.5 var(--font-ui);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.st-q.task {
  font-size: var(--fs-l);
  font-weight: 400;
  line-height: 1.6;
}
/* In der Liste der Fehler ist die Frage nur eine Überschrift. */
.st-explain .st-q {
  margin-bottom: 12px;
  font-size: var(--fs-base);
}
.st-options {
  display: grid;
  gap: 8px;
}
.st-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  padding: 10px 14px;
  text-align: left;
  color: var(--tx-primary);
  border: 1px solid var(--br-default);
  border-radius: var(--r-m);
  transition:
    border-color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}
.st-option:hover:enabled {
  border-color: var(--a-blue-hi);
  background: color-mix(in srgb, var(--a-blue-hi) 10%, var(--bg-card));
}
.st-option.right {
  border-color: var(--p-green);
}
.st-option.wrong {
  border-color: var(--p-red);
}
.st-explain {
  margin-top: 16px;
  padding: 14px;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-m);
}
.st-score {
  font: 600 var(--fs-2xl)/1.3 var(--font-ui);
  margin: 0 0 8px;
}
.st-h {
  font: 600 var(--fs-base)/1.3 var(--font-ui);
  margin: 24px 0 0;
}
@media (max-width: 720px) {
  .st-body {
    padding: 24px 0;
  }
  .st-q {
    font-size: var(--fs-l);
  }
}
</style>
