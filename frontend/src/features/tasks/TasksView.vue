<script setup lang="ts">
import Skeleton from '@/components/Skeleton.vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  createTask,
  deleteTask,
  isOpen,
  listProjects,
  listResources,
  listTasks,
  planRepetitions,
  taskAction,
  type Project,
  type Resource,
  type Task,
} from '@/api/client'
import { useLiveEvents } from '@/composables/useLiveEvents'
import { useLoader } from '@/composables/useLoader'
import { useShortcuts } from '@/composables/useShortcuts'
import { useTaskFilter } from '@/composables/useTaskFilter'
import { useTaskSelection } from '@/composables/useTaskSelection'
import { keepRowHeight, useUndo } from '@/composables/useUndo'
import { t } from '@/lib/i18n'
import { useFreeSlot } from '@/composables/useFreeSlot'
import { addDays, shiftDate, ymd } from '@/lib/dates'
import SelectionBar from '@/components/SelectionBar.vue'
import TaskEditSheet from './components/TaskEditSheet.vue'
import TaskQuickAdd from './components/TaskQuickAdd.vue'
import { IDEAS_PATH } from '@/lib/ideas'
import TaskRow from './components/TaskRow.vue'
import TasksToolbar from './components/TasksToolbar.vue'
import TasksEmptyState from './components/TasksEmptyState.vue'
import TasksKeyboardHelp from './components/TasksKeyboardHelp.vue'
import TaskGithubDialog from './components/TaskGithubDialog.vue'
import RitualRingsDock from './components/RitualRingsDock.vue'
import { useTaskOperations } from './composables/useTaskOperations'

const tasks = ref<Task[]>([])
const projects = ref<Project[]>([])
const resources = ref<Resource[]>([])

const github = ref(false)
const openId = ref<string | null>(null)
const sel = ref<string | null>(null) // Fokus/Auswahl für Tastenkürzel

const quickAddEl = ref<InstanceType<typeof TaskQuickAdd>>()
// Handy: Feld bleibt eingeklappt, bis „Neu“ es öffnet; leer verlassen klappt es wieder ein.
const quickOpen = ref(false)
function openQuick(text?: string) {
  quickOpen.value = true
  void nextTick(() =>
    text === undefined ? quickAddEl.value?.focus() : quickAddEl.value?.setQuick(text),
  )
}
function maybeCloseQuick(e: FocusEvent) {
  const form = e.currentTarget as HTMLElement
  if (form.contains(e.relatedTarget as Node) || quickAddEl.value?.quickEl?.value) return
  quickOpen.value = false
}

const route = useRoute()
const router = useRouter()
const { offer, setDone } = useUndo()
function handleIdeaSaved() {
  error.value = ''
  offer(t('Idee gespeichert'), undefined, () =>
    router.push({ path: '/notes', query: { open: IDEAS_PATH } }),
  )
}

// Filter- und Gruppierungslogik über Composable
const {
  filter,
  projectId,
  search,
  view,
  SORTS,
  GROUPS,
  MAIN_FILTER_IDS,
  projectNameMap,
  todayString,
  dayOf,
  inScope,
  matches,
  counts,
  tabs,
  extra,
  rows,
  groups,
  flat,
} = useTaskFilter(tasks, projects)

const { error, loaded, load, run } = useLoader(async () => {
  ;[tasks.value, projects.value, resources.value] = await Promise.all([
    listTasks(),
    listProjects(),
    listResources(),
  ])
})

const selection = useTaskSelection(
  () => flat.value,
  run,
  () => ymd(addDays(new Date(), 1)),
)
const { picked, onClick: pickRow, onPointerDown, onPointerUp } = selection

// Wenn die aktuell ausgewählte Aufgabe verschwindet, rückt die Auswahl auf den Nachbarn
watch(flat, (now, before) => {
  if (!sel.value || now.some((t) => t.id === sel.value)) return
  const prevIndex = before.findIndex((t) => t.id === sel.value)
  const targetIndex = Math.min(prevIndex, now.length - 1)
  sel.value = now[targetIndex]?.id ?? null
})

const openTask = computed(() => tasks.value.find((t) => t.id === openId.value))

function prioLevel(task: Task): number {
  return ({ LOW: 1, MEDIUM: 2, HIGH: 3, URGENT: 3 } as const)[task.priority as 'LOW'] ?? 2
}

function overdue(task: Task): boolean {
  const d = dayOf(task)
  return isOpen(task) && d !== null && d < todayString()
}

// Rot nur, wenn hohe Priorität auch heute fällig oder überfällig ist
function urgent(task: Task): boolean {
  return prioLevel(task) === 3 && (matches(task, 'heute') || matches(task, 'ueber'))
}

function kidsOf(id: string): Task[] {
  return tasks.value.filter((t) => t.parent_task_id === id)
}

function progress(id: string): string {
  const children = kidsOf(id).filter((c) => c.status !== 'CANCELLED')
  if (!children.length) return ''
  const completed = children.filter((c) => c.status === 'COMPLETED').length
  return `${completed}/${children.length}`
}

function resOf(id: string): Resource[] {
  return resources.value.filter((r) => r.task_id === id)
}

const defaultProject = () => (projectId.value === 'alle' ? null : projectId.value)

const freshCreatedIds = ref<string[]>([])

async function handleTasksCreated(list: Task[], notificationText: string) {
  await load()
  const first = list[0]!
  freshCreatedIds.value = list.map((task) => task.id)
  setTimeout(() => {
    freshCreatedIds.value = []
  }, 1800)

  const isFirstVisible = inScope(first) && matches(first, filter.value)

  offer(
    notificationText,
    () =>
      run(async () => {
        for (const task of list) {
          await deleteTask(task.id, true)
        }
      }),
    isFirstVisible ? undefined : () => focusTask(first.id),
  )
}

const editSlotDay = computed(() => {
  const t = openTask.value
  return t && t.planned_date && !t.planned_start_at ? t.planned_date : null
})

const currentMinuteOfDay = () => {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

const { hint: editSlotHint } = useFreeSlot(
  () => editSlotDay.value,
  () => openTask.value?.estimated_minutes ?? 0,
  todayString,
  currentMinuteOfDay,
)

function takeEditSlot(time: string) {
  if (openTask.value) {
    setTime(openTask.value, time)
  }
}

const {
  formatTaskWhen,
  setDate,
  setTime,
  setEstimate,
  setField,
  setDue,
  toggleTaskStatus,
  trashTask,
} = useTaskOperations(run, offer, setDone, todayString, dayOf, overdue, openId)

// Wiederholungen nach 1, 3, 7 und 14 Tagen; Rückgängig legt sie in den Papierkorb.
async function planRepeats(task: Task) {
  let made: Task[] = []
  if (!(await run(async () => (made = await planRepetitions(task.id))))) return
  if (!made.length) {
    error.value = t('Schon geplant (auch im Papierkorb).')
    return
  }
  offer(t('Wiederholungen nach 1, 3, 7 und 14 Tagen geplant'), () =>
    run(() => Promise.all(made.map((r) => deleteTask(r.id)))),
  )
}

function moveSelection(direction: number) {
  const list = flat.value
  if (!list.length) return

  const currentIndex = list.findIndex((t) => t.id === sel.value)
  const nextIndex =
    currentIndex < 0
      ? direction > 0
        ? 0
        : list.length - 1
      : Math.min(Math.max(currentIndex + direction, 0), list.length - 1)

  sel.value = list[nextIndex]!.id
  if (openId.value) {
    openId.value = sel.value
  }

  void nextTick(() => {
    document.querySelector(`[data-task="${sel.value}"]`)?.scrollIntoView({ block: 'nearest' })
  })
}

useShortcuts((event) => {
  const targetEl = event.target as HTMLElement
  const currentTask = flat.value.find((x) => x.id === sel.value)

  if (event.key === 'n') {
    event.preventDefault()
    openQuick()
  } else if (event.key === 'j') {
    moveSelection(1)
  } else if (event.key === 'k') {
    moveSelection(-1)
  } else if (event.key === 'Enter' && currentTask && !targetEl.closest('button, a')) {
    openId.value = openId.value === currentTask.id ? null : currentTask.id
  } else if (event.key === 'x' && currentTask) {
    void toggleTaskStatus(currentTask)
  } else if (event.key === 's' && currentTask && isOpen(currentTask)) {
    void run(() =>
      taskAction(currentTask.id, currentTask.status === 'IN_PROGRESS' ? 'pause' : 'start'),
    )
  } else if (event.key === 't' && currentTask && isOpen(currentTask)) {
    setDate(currentTask, todayString())
  } else if (event.key === 'm' && currentTask && isOpen(currentTask)) {
    setDate(currentTask, shiftDate(todayString(), 1))
  } else if (/^[1-7]$/.test(event.key)) {
    filter.value = MAIN_FILTER_IDS[Number(event.key) - 1]!
  }
})

function focusTask(id: unknown) {
  const target = tasks.value.find((x) => x.id === id)
  if (!target) return

  filter.value =
    target.status === 'COMPLETED'
      ? 'erledigt'
      : target.status === 'CANCELLED'
        ? 'abgebrochen'
        : 'alle'
  projectId.value = 'alle'
  search.value = ''
  openId.value = target.id
  sel.value = target.id

  void nextTick(() => {
    document.querySelector(`[data-task="${target.id}"]`)?.scrollIntoView({ block: 'center' })
  })
}

function toggleOpenDetail(id: string) {
  openId.value = openId.value === id ? null : id
  sel.value = id
}

function focusNewFromRoute() {
  if (!route.query.new) return
  openQuick(typeof route.query.text === 'string' ? route.query.text : undefined)
  void router.replace({ query: {} })
}
watch(() => route.query.new, focusNewFromRoute)

function filterFromRoute() {
  const queryFilter = route.query.filter
  if (typeof queryFilter === 'string') {
    filter.value = queryFilter
  }
}
watch(() => route.query.filter, filterFromRoute, { immediate: true })

onMounted(() => {
  // Ein wiederhergestellter Entwurf muss auch am Handy sichtbar sein.
  if (quickAddEl.value?.quickEl?.value) quickOpen.value = true
  focusNewFromRoute()
  void load().then(() => focusTask(route.query.task))
})
// Auch wenn die Seite schon offen ist (Jarvis „Öffnen“, Link „Ursprungsaufgabe“): neu laden, dann zeigen.
watch(
  () => route.query.task,
  (id) => {
    if (id) void load().then(() => focusTask(id))
  },
)

useLiveEvents(load)
</script>

<template>
  <div class="view-inner tk-view" :class="{ 'tk-split': openTask }">
    <div class="tk-left">
      <div class="tk-scroll">
        <h1 class="v-title sr-only">{{ $t('Aufgaben') }}</h1>
        <div v-if="error" class="badge" role="alert">{{ error }}</div>

        <!-- Toolbar & Filter -->
        <TasksToolbar
          :tabs="tabs"
          :extra="extra"
          :filter="filter"
          :counts="counts"
          :search="search"
          :projects="projects"
          :project-id="projectId"
          :view="view"
          :groups="GROUPS"
          :sorts="SORTS"
          :selection-mode="selection.mode.value"
          @update:filter="filter = $event"
          @update:search="search = $event"
          @update:project-id="projectId = $event"
          @update:group="view.group = $event as any"
          @update:sort="view.sort = $event as any"
          @open-github="github = true"
          @toggle-selection="selection.mode.value = !selection.mode.value"
        />

        <!-- Quick Add Formular -->
        <TaskQuickAdd
          ref="quickAddEl"
          :class="{ 'qa-shut': !quickOpen }"
          :projects="projects"
          :tasks="tasks"
          :default-project-id="defaultProject()"
          :today-string="todayString()"
          @created="handleTasksCreated"
          @error="error = $event"
          @idea-saved="handleIdeaSaved"
          @focusout="maybeCloseQuick"
        />

        <!-- Aufgabenliste -->
        <div class="tasks-layout" :class="{ 'with-aside': openTask }">
          <div class="tasks-main" role="tabpanel" :aria-labelledby="`tk-tab-${filter}`">
            <Skeleton v-if="!loaded" :count="8" />

            <TasksEmptyState
              v-else-if="!rows.length"
              :filter="filter"
              :search="search"
              :project-id="projectId"
              @select-example="openQuick($event)"
            />

            <div v-if="rows.length" class="tasks-table">
              <div v-for="group in groups" :key="group.key" class="tgroup">
                <div
                  v-if="group.title"
                  class="tgroup-hdr"
                  :class="{ od: view.group === 'due' && group.key === '0' }"
                >
                  <span class="tgroup-title">{{ group.title }}</span>
                  <span class="count">{{ group.rows.length }}</span>
                </div>

                <TransitionGroup
                  tag="div"
                  name="row"
                  class="tasklist"
                  @before-leave="keepRowHeight"
                >
                  <TaskRow
                    v-for="task in group.rows"
                    :key="task.id"
                    :task="task"
                    :is-selected="sel === task.id"
                    :is-picked="picked.includes(task.id)"
                    :is-fresh="freshCreatedIds.includes(task.id)"
                    :is-open-detail="openId === task.id"
                    :project-name="
                      task.project_id ? projectNameMap.get(task.project_id) : undefined
                    "
                    :subtasks-progress="progress(task.id)"
                    :is-urgent="urgent(task)"
                    :is-overdue="overdue(task)"
                    :when-text="formatTaskWhen(task).text"
                    :when-tip="formatTaskWhen(task).tip"
                    @toggle-status="toggleTaskStatus"
                    @open-detail="toggleOpenDetail"
                    @pick="pickRow"
                    @pointer-down="onPointerDown"
                    @pointer-up="onPointerUp"
                  />
                </TransitionGroup>
              </div>
            </div>
          </div>
        </div>

        <SelectionBar
          v-if="picked.length || selection.mode.value"
          :count="picked.length"
          :projects="projects.filter((p) => p.status !== 'ARCHIVED')"
          @tomorrow="selection.toTomorrow()"
          @project="selection.toProject"
          @trash="selection.trash"
          @clear="selection.clear"
        />

        <TasksKeyboardHelp v-if="loaded && !rows.length" />
      </div>

      <RitualRingsDock :projects="projects" />
    </div>

    <!-- Modale Detailansicht als ausgelagerte Komponente -->
    <TaskEditSheet
      v-if="openTask"
      :task="openTask"
      :projects="projects"
      :resources="resOf(openTask.id)"
      :sub-tasks="kidsOf(openTask.id)"
      :progress-text="progress(openTask.id)"
      :edit-slot-hint="editSlotHint"
      :today-str="todayString()"
      @close="openId = null"
      @update-field="(field, val) => setField(openTask!, field, val)"
      @set-date="(d) => setDate(openTask!, d)"
      @set-time="(t) => setTime(openTask!, t)"
      @set-due="(d) => setDue(openTask!, d)"
      @set-estimate="(m) => setEstimate(openTask!, m)"
      @toggle-subtask="toggleTaskStatus"
      @add-subtask="
        (title) => {
          void run(async () => {
            await createTask({
              title,
              parent_task_id: openTask!.id,
              project_id: openTask!.project_id,
            })
          })
        }
      "
      @trash="trashTask(openTask)"
      @repeat="planRepeats(openTask)"
      @take-edit-slot="takeEditSlot"
      @run="run"
      @reload="load"
    />

    <!-- GitHub-Dialog -->
    <TaskGithubDialog
      :open="github"
      :projects="projects"
      @close="github = false"
      @open-task="
        (id) => {
          github = false
          void load().then(() => focusTask(id))
        }
      "
      @changed="load"
    />
  </div>
</template>

<style scoped>
.tk-view {
  height: 100%;
  padding-bottom: 0;
  display: flex;
  flex-direction: column;
}
@media (max-width: 640px) {
  .tk-view {
    height: auto;
    min-height: 100%; /* füllt den Bildschirm, damit die Gewohnheiten auch bei kurzer Liste unten stehen */
    padding-bottom: 76px; /* main hält schon die Leiste samt Safe Area frei; hier nur der „+“-Knopf darüber */
  }
}
.tk-left {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.tk-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-bottom: 20px;
}

.rec-i {
  color: var(--tx-muted);
  font-size: var(--fs-m);
  line-height: 1;
}

.tasks-layout {
  margin-top: 16px;
}

/* Listenansicht ohne Kasten: Struktur kommt aus Kopfzeile, Gruppentiteln und feinen Trennlinien */
.tgroup-hdr {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  margin-bottom: 8px;
  font: 600 var(--fs-l)/1.2 var(--font-ui);
  color: var(--tx-primary);
}
.tasks-table .tgroup {
  margin: 0;
}
.tasks-table .tgroup + .tgroup {
  margin-top: 40px;
}
.tgroup-hdr .count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-base);
  font-weight: 400;
  color: var(--tx-muted);
}

@media (min-width: 1001px) {
  .view-inner.tk-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    max-width: none;
    padding: 0;
    height: var(--view-h);
  }
  .tk-split .tk-left {
    min-width: 0;
    padding: 32px 40px 0 32px;
  }
}

.tk-sum {
  font: 400 var(--fs-s)/1 var(--font-ui);
  color: var(--tx-muted);
}

@media (max-width: 640px) {
  .tk-sum {
    display: none;
  }
  .v-head-row .btn-primary {
    display: none;
  }
}

.btn-primary .key {
  margin-left: 6px;
  color: inherit;
  opacity: 0.6;
}
</style>
