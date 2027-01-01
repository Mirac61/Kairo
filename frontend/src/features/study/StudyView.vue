<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  getStudy,
  listCards,
  listNotes,
  listProjects,
  listTimeEntries,
  setStudyRequires,
  suggestStudyTree,
  setStudyWeight,
  updateProject,
  type Card,
  type NoteNode,
  type Project,
  type Study,
  type StudyTopic,
} from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import SegTabs from '@/components/SegTabs.vue'
import StudyPlan from './components/StudyPlan.vue'
import StudyQuiz from './components/StudyQuiz.vue'
import StudyTree from './components/StudyTree.vue'
import Skeleton from '@/components/Skeleton.vue'
import { useLiveEvents } from '@/composables/useLiveEvents'
import { useLoader } from '@/composables/useLoader'
import { stageOf } from '@/lib/cards'
import { addDays, dur, entryMinutes, examText, ymd } from '@/lib/dates'
import { t } from '@/lib/i18n'
import { store } from '@/lib/storage'
import {
  folders,
  isTask,
  nextTopic,
  roundQuestions,
  shortName,
  unlockedBy,
  type QuizRun,
} from '@/lib/study'

// Lernseite: ein Modul mit Prüfung, Themen (Dateien aus dem Notizordner). ?module= in der URL.
const route = useRoute()
const router = useRouter()
const modules = ref<Project[]>([])
const tree = ref<NoteNode[]>([])
const study = ref<Study | null>(null)
const allCards = ref<Card[]>([])
const minutes = ref(0) // im Modul erfasst, letzte 7 Tage
const today = ymd(new Date())

const moduleId = computed(() => {
  const q = String(route.query.module ?? '')
  return modules.value.some((m) => m.id === q) ? q : (modules.value[0]?.id ?? '')
})

const { error, loaded, load, run } = useLoader(async () => {
  const now = new Date()
  const [ps, ns, cs, es] = await Promise.all([
    listProjects(),
    listNotes(),
    listCards(),
    listTimeEntries(addDays(now, -7), now),
  ])
  tree.value = ns
  allCards.value = cs
  modules.value = ps
    .filter((p) => p.kind === 'MODULE' && p.status === 'ACTIVE')
    .sort((a, b) => (a.exam_date ?? '9').localeCompare(b.exam_date ?? '9'))
  const id = moduleId.value
  const s = id ? await getStudy(id) : null
  if (id !== moduleId.value) return // inzwischen ein anderes Modul gewählt
  if (!study.value && s) moreOpen.value = !s.topics.length
  study.value = s
  minutes.value = es.filter((e) => e.project_id === id).reduce((sum, e) => sum + entryMinutes(e), 0)
})
const moreOpen = ref(false)
onMounted(load)
useLiveEvents(load)
watch(moduleId, (_, old) => {
  if (!old) return // erster Ladevorgang läuft noch
  study.value = null
  void load()
})

// Karten des Moduls: sein Fach und alle aus Notizen in seinem Ordner.
const cards = computed(() => {
  const s = study.value
  const folder = s?.project.notes_folder
  return allCards.value.filter(
    (c) => c.deck === s?.deck || (!!folder && c.note_path?.startsWith(`${folder}/`)),
  )
})
const cardStats = computed(() => ({
  due: cards.value.filter((c) => c.due).length,
  settled: cards.value.filter((c) => stageOf(c) === 'settled').length,
  n: cards.value.length,
}))

const set = (patch: Partial<Project>) => run(() => updateProject(moduleId.value, patch))
const weigh = (paths: string[], weight: number) =>
  run(() => setStudyWeight(moduleId.value, paths, weight))
const valueOf = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value

const allFolders = computed(() => {
  const list = folders(tree.value)
  const cur = study.value?.project.notes_folder
  return cur && !list.includes(cur) ? [cur, ...list] : list
})

const exam = computed(() => examText(study.value?.project.exam_date, today))

const next = computed(() => study.value && nextTopic(study.value, today))
const hasRound = computed(() => !!study.value && roundQuestions(study.value.topics).length > 0)

// ?quiz=<Thema> zeigt nur das Quiz, ?round=<Nummer> eine kurze Runde; eine neue Nummer mischt neue Fragen.
const again = () =>
  router.replace({
    query: { ...route.query, round: Number(route.query.round) + 1 },
    state: { run: '' }, // sonst bliebe die Runde von der Startseite hängen
  })
const quiz = computed(() => {
  const s = study.value
  const x = s?.topics.find((o) => o.id === route.query.quiz)
  // Von der Startseite kommt eine Runde mit, deren erste Frage schon beantwortet ist.
  const started: QuizRun | undefined =
    !x && route.query.round && history.state?.run ? JSON.parse(history.state.run) : undefined
  const questions = x
    ? x.content?.questions
    : (started?.items.map((o) => o.q) ?? (route.query.round && s && roundQuestions(s.topics)))
  if (!s || !questions || !questions.length) return null
  const after = nextTopic(s, today, x?.path)
  return {
    topic: x,
    questions,
    started,
    name: x ? shortName(x, s.topics) : t('Kurze Runde'),
    module: { id: s.project.id, name: s.project.name },
    jarvis: s.jarvis,
    deck: s.deck,
    cards: allCards.value,
    next: after && {
      path: after.path,
      name: shortName(after, s.topics),
      question: after.content?.questions.find((q) => !isTask(q))?.question,
    },
    unlocked: (x ? unlockedBy(x, s.topics, today) : []).map((o) => ({
      path: o.path,
      name: shortName(o, s.topics),
    })),
  }
})
const mastered = computed(() => study.value?.topics.filter((x) => x.mastered_on).length ?? 0)
const learned = computed(() => study.value?.topics.filter((x) => x.due).length ?? 0)

const linked = computed(() => study.value?.topics.some((x) => x.requires.length) ?? false)
// Ohne eigene Wahl: der Baum, sobald es Verbindungen gibt, sonst die Liste.
const chosenView = ref(store.get('kairo-study-view'))
const view = computed(() => chosenView.value || (linked.value ? 'tree' : 'list'))
const setView = (v: string) => {
  chosenView.value = v
  store.set('kairo-study-view', v)
}

const suggesting = ref(false)
async function suggest() {
  if (linked.value && !confirm(t('Die bisherigen Voraussetzungen werden ersetzt. Fortfahren?')))
    return
  suggesting.value = true
  if (await run(() => suggestStudyTree(moduleId.value))) setView('tree')
  suggesting.value = false
}

// Solange gespeichert wird, ist x.requires alt: ein zweiter Haken würde den ersten überschreiben.
const saving = ref(false)
async function require(x: StudyTopic, id: string, e: Event) {
  const box = e.target as HTMLInputElement
  const list = box.checked ? [...x.requires, id] : x.requires.filter((r) => r !== id)
  setView('list') // sonst springt die Ansicht beim ersten Haken zum Baum
  saving.value = true
  if (!(await run(() => setStudyRequires(x.id, list)))) box.checked = !box.checked
  saving.value = false
}

function status(x: StudyTopic): string {
  if (x.missing) return t('Datei liegt nicht mehr im Ordner')
  if (!x.due) return t('Noch nicht gelernt')
  const score = t('Zuletzt {n} %', { n: x.last_score })
  return x.due <= today ? `${t('Heute wiederholen')} · ${score}` : score
}

const fileName = (p: string) => p.slice((study.value?.project.notes_folder?.length ?? -1) + 1)
</script>

<template>
  <div v-if="quiz" class="view-inner">
    <StudyQuiz
      :key="quiz.topic?.id ?? `round-${moduleId}-${route.query.round}`"
      v-bind="quiz"
      @changed="load"
      @again="again"
    />
  </div>
  <div v-else class="view-inner">
    <PageHeader :title="$t('Lernen')">
      <SegTabs
        v-if="modules.length > 1"
        :label="$t('Fach')"
        :options="modules.map((m) => ({ value: m.id, label: m.name }))"
        :model-value="moduleId"
        @update:model-value="(id) => router.push({ path: '/study', query: { module: id } })"
      />
      <span v-else-if="modules[0]" class="ph-label">{{ modules[0].name }}</span>
      <b v-if="exam" class="sv-exam">{{ exam }}</b>
    </PageHeader>

    <p v-if="error" class="sv-hint" role="alert">{{ error }}</p>
    <Skeleton v-if="!loaded || (moduleId && !study && !error)" :count="6" />
    <div v-else-if="!modules.length" class="empty-cta">
      <p class="v-sub">
        {{ $t('Noch keine Uni-Module. Leg eins unter „Bereiche“ an (Art: Uni-Modul).') }}
      </p>
      <RouterLink class="btn btn-secondary" to="/projects">{{ $t('Bereiche') }}</RouterLink>
    </div>

    <template v-else-if="study">
      <div class="sv-set">
        <label>
          <span class="lbl">{{ $t('Prüfung') }}</span>
          <input
            class="input"
            type="date"
            :value="study.project.exam_date ?? ''"
            @change="(e) => set({ exam_date: valueOf(e) })"
          />
        </label>
        <label>
          <span class="lbl">{{ $t('Lernart') }}</span>
          <select
            class="input"
            :value="study.project.study_mode"
            @change="(e) => set({ study_mode: valueOf(e) as Project['study_mode'] })"
          >
            <option value="UNDERSTAND">{{ $t('Verstehen') }}</option>
            <option value="MEMORIZE">{{ $t('Auswendig') }}</option>
          </select>
        </label>
        <label>
          <span class="lbl">{{ $t('Stoff') }}</span>
          <select
            class="input"
            :value="study.project.notes_folder"
            @change="(e) => set({ notes_folder: valueOf(e) })"
          >
            <option value="">{{ $t('Ordner wählen …') }}</option>
            <option v-for="f in allFolders" :key="f" :value="f">{{ f }}</option>
          </select>
        </label>
      </div>

      <p class="sv-hint">
        <template v-if="cardStats.n">
          <RouterLink class="col-link" to="/cards">{{
            $t('Lernkarten: {due} fällig, {settled} von {n} sitzen', cardStats)
          }}</RouterLink>
          ·
        </template>
        {{ $t('Lernzeit in 7 Tagen: {time}', { time: dur(minutes) }) }}
      </p>

      <StudyPlan :modules="modules" />

      <p v-if="!study.jarvis" class="sv-hint">
        {{
          $t(
            'Jarvis ist nicht eingerichtet (API-Key fehlt). Die Unterlagen kannst du trotzdem lesen.',
          )
        }}
      </p>

      <section>
        <h2 class="sv-h">{{ $t('Themen') }}</h2>
        <div v-if="study.topics.length" class="sv-next">
          <RouterLink
            v-if="next"
            class="btn btn-primary"
            :to="{ path: '/notes', query: { open: next.path, quiz: '1' } }"
            >{{ $t('Weiterlernen: {name}', { name: shortName(next, study.topics) }) }}</RouterLink
          >
          <RouterLink
            v-if="hasRound"
            class="btn btn-secondary"
            :to="{ path: '/study', query: { module: moduleId, round: '1' } }"
            >{{ $t('Kurze Runde') }}</RouterLink
          >
          <span class="sv-hint">
            {{
              view === 'tree'
                ? $t('{n} von {m} Themen bestanden', { n: mastered, m: study.topics.length })
                : $t('{n} von {m} Themen gelernt', { n: learned, m: study.topics.length })
            }}<template v-if="!next && learned === study.topics.length">
              · {{ $t('Für heute ist nichts mehr dran') }}</template
            >
          </span>
        </div>
        <div v-if="study.topics.length > 1" class="sv-next">
          <SegTabs
            :label="$t('Ansicht')"
            :options="[
              { value: 'tree', label: $t('Baum') },
              { value: 'list', label: $t('Liste') },
            ]"
            :model-value="view"
            @update:model-value="setView"
          />
          <button
            v-if="study.jarvis"
            type="button"
            class="btn btn-ghost"
            :disabled="suggesting"
            @click="suggest"
          >
            {{ suggesting ? $t('Jarvis sortiert …') : $t('Baum vorschlagen') }}
          </button>
        </div>
        <template v-if="study.topics.length > 1 && view === 'tree'">
          <p v-if="!linked" class="sv-hint">
            {{
              $t(
                'Noch ohne Verbindungen. Lass Jarvis sie vorschlagen oder setz sie in der Liste unter „Braucht zuerst“.',
              )
            }}
          </p>
          <StudyTree :key="moduleId" :topics="study.topics" :next="next?.id" :today="today" />
        </template>
        <ul v-else-if="study.topics.length" class="sv-list">
          <li v-for="x in study.topics" :key="x.id" class="sv-topic">
            <RouterLink class="sv-open" :to="{ path: '/notes', query: { open: x.path } }">
              <span class="sv-name">{{ x.name }}</span>
              <span v-if="x.content" class="sv-sum">{{ x.content.summary }}</span>
              <span class="sv-meta"
                >{{ status(x)
                }}<template v-if="x.content"> · {{ $t('Quiz gespeichert') }}</template></span
              >
            </RouterLink>
            <RouterLink
              class="icon-btn"
              :aria-label="`${$t('Quiz')}: ${x.name}`"
              :title="
                x.content ? $t('Gespeichertes Quiz öffnen') : $t('Überblick und Quiz erstellen')
              "
              :to="{ path: '/notes', query: { open: x.path, quiz: '1' } }"
            >
              <svg class="ic"><use href="#i-study" /></svg>
            </RouterLink>
            <button
              type="button"
              class="icon-btn"
              :aria-label="$t('Thema weglassen')"
              :title="$t('Thema weglassen')"
              @click="weigh([x.path], 0)"
            >
              <svg class="ic"><use href="#i-x" /></svg>
            </button>
            <details v-if="study.topics.length > 1" class="sv-req">
              <summary>
                {{ $t('Braucht zuerst')
                }}<template v-if="x.requires.length"> ({{ x.requires.length }})</template>
              </summary>
              <label v-for="o in study.topics.filter((o) => o.id !== x.id)" :key="o.id">
                <input
                  type="checkbox"
                  :disabled="saving"
                  :checked="x.requires.includes(o.id)"
                  @change="(e) => require(x, o.id, e)"
                />
                {{ o.name }}
              </label>
            </details>
          </li>
        </ul>
        <p v-else class="sv-hint">
          {{
            !study.project.notes_folder
              ? $t('Wähl den Ordner in deinen Notizen, in dem Skript und Mitschriften liegen.')
              : study.files.length
                ? $t('Noch keine Themen gewählt.')
                : $t('In diesem Ordner liegen keine Notizen oder PDFs.')
          }}
        </p>

        <details
          v-if="study.files.length"
          class="sv-more"
          :open="moreOpen"
          @toggle="moreOpen = ($event.target as HTMLDetailsElement).open"
        >
          <summary>{{ $t('Weitere Dateien') }} · {{ study.files.length }}</summary>
          <button type="button" class="btn btn-secondary" @click="weigh(study.files, 1)">
            {{ $t('Alle aufnehmen') }}
          </button>
          <ul class="sv-list">
            <li v-for="f in study.files" :key="f" class="sv-topic">
              <span class="sv-file">{{ fileName(f) }}</span>
              <button
                type="button"
                class="btn btn-ghost"
                :aria-label="`${$t('Aufnehmen')}: ${fileName(f)}`"
                @click="weigh([f], 1)"
              >
                {{ $t('Aufnehmen') }}
              </button>
            </li>
          </ul>
        </details>
      </section>
    </template>
  </div>
</template>

<style scoped>
.sv-exam {
  font-size: var(--fs-m);
  color: var(--tx-primary);
}
.sv-set {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
  margin: 16px 0;
}
.sv-set label {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.sv-hint {
  margin: 0 0 12px;
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
.sv-h {
  font: 600 var(--fs-base)/1.3 var(--font-ui);
  color: var(--tx-secondary);
  margin: 0 0 10px;
}
.sv-next {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-bottom: 12px;
}
.sv-next .btn {
  height: auto;
  min-height: 34px;
  line-height: 1.3;
  text-decoration: none;
  padding-block: 8px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.sv-next .sv-hint {
  margin: 0;
}
.sv-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.sv-topic {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--br-subtle);
}
.sv-open {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
  padding: 10px 4px;
  text-align: left;
  text-decoration: none;
  border-radius: var(--r-s);
}
.sv-open:hover {
  background: var(--bg-2);
}
.sv-name,
.sv-file {
  color: var(--tx-primary);
  overflow-wrap: anywhere;
}
.sv-name {
  font-weight: 500;
}
.sv-file {
  flex: 1;
  min-width: 0;
  font-size: var(--fs-m);
}
.sv-sum {
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
.sv-meta {
  color: var(--tx-muted);
  font-size: var(--fs-s);
}
.sv-req {
  flex-basis: 100%;
  padding: 0 4px 8px;
  color: var(--tx-secondary);
  font-size: var(--fs-s);
}
.sv-req summary {
  cursor: pointer;
}
.sv-req label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
}
.sv-req input {
  accent-color: var(--tx-primary);
}
.sv-more {
  margin-top: 16px;
}
.sv-more summary {
  cursor: pointer;
  color: var(--tx-secondary);
  font-size: var(--fs-m);
  margin-bottom: 10px;
}
</style>
