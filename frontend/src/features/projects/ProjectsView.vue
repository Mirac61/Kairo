<script setup lang="ts">
import Skeleton from '@/components/Skeleton.vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  api,
  createProject,
  createTask,
  deleteProject,
  listProjects,
  listResources,
  listTasks,
  isOpen,
  updateProject,
  updateTask,
  type Project,
  type Resource,
  type Task,
} from '@/api/client'
import { useLiveEvents } from '@/composables/useLiveEvents'
import { useLoader } from '@/composables/useLoader'
import { useShortcuts } from '@/composables/useShortcuts'
import { projectColor } from '@/lib/projectColor'
import { projectIconOf } from '@/lib/projectIcons'
import { locale, t } from '@/lib/i18n'
import { daysAgo, examText, hm, ymd } from '@/lib/dates'
import { store } from '@/lib/storage'
import SearchField from '@/components/SearchField.vue'
import PageHeader from '@/components/PageHeader.vue'
import IconButton from '@/components/IconButton.vue'
import SegTabs from '@/components/SegTabs.vue'
import ProjectDetailAside from './components/ProjectDetailAside.vue'
import ProjectCreateDialog from './components/ProjectCreateDialog.vue'

const STATUS = computed<Record<string, string>>(() => ({
  ACTIVE: t('Aktiv'),
  PAUSED: t('Pausiert'),
  COMPLETED: t('Abgeschlossen'),
  ARCHIVED: t('Archiviert'),
}))

interface Progress {
  project_id: string | null
  done_tasks: number
  total_tasks: number
  tracked_minutes: number
}

interface ProjectStat {
  project_id: string
  week_minutes: number
  total_minutes: number
  last_active_at: string
}

const route = useRoute()
const projects = ref<Project[]>([])
const resources = ref<Resource[]>([])
const tasks = ref<Task[]>([])
const minutes = ref<Record<string, { week: number; total: number; last: number }>>({})
const openId = ref<string | null>(null)
const progress = ref<Record<string, Progress>>({})
const isCreateDialogOpen = ref(false)

const openProject = computed(() => projects.value.find((p) => p.id === openId.value))
const openTasks = (id: string) => tasks.value.filter((t) => t.project_id === id && isOpen(t))

const { error, loaded, load, run } = useLoader(async () => {
  const today = ymd(new Date())
  const [ps, rs, rv, ts, es] = await Promise.all([
    listProjects(),
    listResources(),
    api<{ projects: Progress[] }>(`/review?from=${today}&to=${today}`),
    listTasks(),
    api<ProjectStat[]>('/projects/stats'),
  ])
  projects.value = ps
  resources.value = rs
  tasks.value = ts
  minutes.value = Object.fromEntries(
    es.map((s) => [
      s.project_id,
      { week: s.week_minutes, total: s.total_minutes, last: Date.parse(s.last_active_at) },
    ]),
  )
  progress.value = Object.fromEntries(
    rv.projects.filter((p) => p.project_id).map((p) => [p.project_id!, p]),
  )
})

function openNewDialog() {
  error.value = ''
  isCreateDialogOpen.value = true
}

async function handleCreateProject(payload: Parameters<typeof createProject>[0]) {
  let created: Project | undefined
  const ok = await run(async () => {
    created = await createProject(payload)
  })
  if (ok && created) {
    isCreateDialogOpen.value = false
    await load()
    openId.value = created.id
  }
}

async function handleSetField(p: Project, patch: Partial<Project>) {
  const updated = await run(() => updateProject(p.id, patch))
  if (updated) {
    Object.assign(p, updated)
  }
}

async function handleToggleTask(t: Task) {
  const next = t.status === 'COMPLETED' ? 'PLANNED' : 'COMPLETED'
  await run(() => updateTask(t.id, { status: next }))
  await load()
}

async function handleAddTask(p: Project, title: string) {
  await run(() => createTask({ title, project_id: p.id, status: 'PLANNED' }))
  await load()
}

async function handleDeleteCurrentProject(p: Project) {
  const ok = await run(() => deleteProject(p.id))
  if (ok) {
    openId.value = null
    await load()
  }
}

const search = ref('')
const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q
    ? projects.value.filter((p) =>
        `${p.name} ${p.description} ${p.local_path ?? ''}`.toLowerCase().includes(q),
      )
    : projects.value
})

const LAYOUT_KEY = 'kairo-projects-layout'
const tab = ref('ACTIVE')
const sort = ref<'recent' | 'name'>('recent')
// Liste ist der ruhige Standard; Kacheln nur auf Wunsch.
const layout = ref<'grid' | 'list'>('list')

if (store.get(LAYOUT_KEY) === 'grid') layout.value = 'grid'
function setLayout(l: 'grid' | 'list') {
  layout.value = l
  store.set(LAYOUT_KEY, l)
}

// Leere Reiter bleiben weg, der gewählte bleibt stehen.
const tabs = computed(() =>
  Object.entries(STATUS.value)
    .map(([status, label]) => ({
      status,
      label,
      n: shown.value.filter((p) => p.status === status).length,
    }))
    .filter((t) => t.n || t.status === tab.value),
)

const list = computed(() =>
  shown.value
    .filter((p) => p.status === tab.value)
    .sort((a, b) =>
      sort.value === 'name'
        ? a.name.localeCompare(b.name, locale.value)
        : (minutes.value[b.id]?.last ?? 0) - (minutes.value[a.id]?.last ?? 0),
    ),
)

const lastActive = (id: string) => {
  const t = minutes.value[id]?.last
  return t ? daysAgo(ymd(new Date(t)), ymd(new Date())) : ''
}

const exam = (p: Project) => (p.kind === 'MODULE' ? examText(p.exam_date, ymd(new Date())) : '')

const fractionText = (id: string) => {
  const p = progress.value[id]
  return p?.total_tasks ? `${p.done_tasks}/${p.total_tasks}` : ''
}

// Die Extension öffnet den Workspace des Projekts.
const inCode = (p: Project) => {
  window.location.href = `vscodium://kairo-local.kairo/open?project=${p.id}`
}

// Offene GitHub-Issues je Projekt
const issueCount = ref<Record<string, number>>({})
const loadIssueCounts = () =>
  Promise.all(
    projects.value
      .filter((p) => p.local_path)
      .map(async (p) => {
        try {
          const r = await api<{ repo: string; issues: unknown[] }>(
            `/projects/${p.id}/github/issues`,
          )
          if (r.repo) issueCount.value[p.id] = r.issues.length
        } catch {
          // kein gh oder GitHub nicht erreichbar
        }
      }),
  )

function focusFromRoute() {
  const p = projects.value.find((x) => x.id === route.query.project)
  if (!p) return
  tab.value = p.status
  search.value = ''
  openId.value = p.id
  void nextTick(() =>
    document.querySelector(`[data-project="${p.id}"]`)?.scrollIntoView({ block: 'center' }),
  )
}

watch(() => route.query.project, focusFromRoute)

onMounted(
  () =>
    void load().then(() => {
      focusFromRoute()
      return loadIssueCounts()
    }),
)
useLiveEvents(load)

function moveSelection(direction: number) {
  const l = list.value
  if (!l.length) return
  const i = l.findIndex((p) => p.id === openId.value)
  const next =
    l[
      i < 0
        ? direction > 0
          ? 0
          : l.length - 1
        : Math.min(Math.max(i + direction, 0), l.length - 1)
    ]!
  openId.value = next.id
  void nextTick(() =>
    document.querySelector(`[data-project="${next.id}"]`)?.scrollIntoView({ block: 'nearest' }),
  )
}

useShortcuts((e) => {
  const el = e.target as HTMLElement
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
  if (e.key === 'j') moveSelection(1)
  else if (e.key === 'k') moveSelection(-1)
  else if (e.key === 'Escape') openId.value = null
})
</script>

<template>
  <div class="view-inner" :class="{ 'proj-split': !!openProject }">
    <div class="proj-left">
      <PageHeader :title="$t('Bereiche')">
        <SegTabs
          v-model="tab"
          :label="$t('Filter')"
          :options="
            tabs.map((x) => ({ value: x.status, label: x.label, count: loaded ? x.n : undefined }))
          "
        />
        <template #actions>
          <select v-model="sort" class="input" :aria-label="$t('Sortieren nach')">
            <option value="recent">{{ $t('Zuletzt aktiv') }}</option>
            <option value="name">{{ $t('Name') }}</option>
          </select>
          <IconButton
            :icon="layout === 'list' ? 'grid' : 'list'"
            :label="layout === 'list' ? $t('Kacheln') : $t('Liste')"
            @click="setLayout(layout === 'list' ? 'grid' : 'list')"
          />
          <SearchField v-model="search" :label="$t('Projekte durchsuchen')" />
          <IconButton icon="plus" :label="$t('Neues Projekt')" @click="openNewDialog()" />
        </template>
      </PageHeader>

      <div v-if="error && !isCreateDialogOpen" class="badge" role="alert">{{ error }}</div>

      <Skeleton v-if="!loaded" kind="cards" class="proj-list" :class="layout" />
      <div v-else-if="!projects.length" class="empty-cta">
        <p class="v-sub">
          {{ $t('Noch keine Projekte. Ein Projekt bündelt Aufgaben, Notizen und die Zeit dafür.') }}
        </p>
        <button class="btn" type="button" @click="openNewDialog()">
          {{ $t('Erstes Projekt anlegen') }}
        </button>
      </div>

      <div v-else-if="!list.length" class="v-sub">
        {{
          search
            ? $t('Keine Projekte für „{q}“ in „{tab}“.', { q: search, tab: STATUS[tab] ?? '' })
            : $t('Keine Projekte in „{tab}“.', { tab: STATUS[tab] ?? '' })
        }}
      </div>

      <div v-else class="proj-list" :class="layout">
        <article
          v-for="p in list"
          :key="p.id"
          :data-project="p.id"
          class="proj-card"
          :class="{ selected: openId === p.id }"
          :style="{ '--pc': projectColor(p.id) }"
          tabindex="0"
          role="button"
          :aria-expanded="openId === p.id"
          @click="openId = openId === p.id ? null : p.id"
          @keydown.enter.self="openId = openId === p.id ? null : p.id"
        >
          <div class="proj-head">
            <svg class="ic proj-ic" aria-hidden="true"><use :href="`#${projectIconOf(p)}`" /></svg>
            <div class="proj-title-wrap">
              <div class="proj-name">
                {{ p.name }}
                <span v-if="p.kind === 'MODULE'" class="proj-kind">{{ $t('Modul') }}</span>
              </div>
            </div>
            <button
              v-if="p.local_path"
              class="icon-btn act-code"
              type="button"
              :title="$t('In VSCodium öffnen: {name}', { name: p.name })"
              :aria-label="$t('In VSCodium öffnen: {name}', { name: p.name })"
              @click.stop="inCode(p)"
            >
              <svg class="ic"><use href="#i-external" /></svg>
            </button>
          </div>

          <div v-if="p.description" class="proj-desc">{{ p.description }}</div>

          <div class="proj-foot">
            <span v-if="exam(p)" class="proj-stat"
              ><b>{{ exam(p) }}</b></span
            >
            <span v-if="issueCount[p.id]" class="proj-stat issues">
              <b class="mono">{{ issueCount[p.id] }}</b> {{ $t('GitHub-Issues') }}
            </span>
            <span v-if="fractionText(p.id)" class="proj-stat tasks">
              <b class="mono">{{ fractionText(p.id) }}</b> {{ $t('erledigt') }}
            </span>
            <span v-else class="proj-stat tasks">
              <b class="mono">{{ openTasks(p.id).length }}</b> {{ $t('offen') }}
            </span>
            <span class="proj-stat time" :class="{ 'sr-hide': !minutes[p.id]?.week }">
              <template v-if="minutes[p.id]?.week">
                <b class="mono">{{ hm(minutes[p.id]!.week) }}</b> {{ $t('diese Woche') }}
              </template>
            </span>
            <span class="proj-last">
              {{ lastActive(p.id) ? $t('aktiv {when}', { when: lastActive(p.id) }) : '' }}
            </span>
          </div>
        </article>
      </div>
    </div>

    <!-- RECHTES DETAIL-PANEL -->
    <ProjectDetailAside
      v-if="openProject"
      :project="openProject"
      :resources="resources"
      :tasks="tasks"
      :week-minutes="minutes[openProject.id]?.week"
      :total-minutes="minutes[openProject.id]?.total"
      :fraction-text="fractionText(openProject.id)"
      @close="openId = null"
      @set-field="(patch) => handleSetField(openProject!, patch)"
      @add-task="(title) => handleAddTask(openProject!, title)"
      @toggle-task="handleToggleTask"
      @delete-project="handleDeleteCurrentProject(openProject!)"
      @reload="load"
      @run="run"
    />

    <!-- DIALOG FÜR NEUES PROJEKT -->
    <ProjectCreateDialog
      :open="isCreateDialogOpen"
      :error="error"
      @close="isCreateDialogOpen = false"
      @save="handleCreateProject"
    />
  </div>
</template>

<style scoped>
.proj-kind {
  margin-left: 6px;
  color: var(--tx-muted);
  font: 400 var(--fs-xs)/1 var(--font-ui);
}
.spacer {
  flex: 1;
}

/* Kacheln */
.proj-list.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}
.proj-card {
  display: flex;
  flex-direction: column;
  padding: 16px;
  background: var(--bg-card);
  border-radius: var(--r-m);
  cursor: pointer;
  transition: background var(--dur) var(--ease);
}
.proj-card:hover {
  background: var(--bg-2);
}
.proj-card.selected {
  background: color-mix(in srgb, var(--pc) 10%, var(--bg-card));
}

.proj-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.proj-ic {
  flex: none;
  width: 20px;
  height: 20px;
  color: var(--pc);
}
.proj-title-wrap {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}
.proj-name {
  font: 600 var(--fs-l)/1.3 var(--font-ui);
  color: var(--tx-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.proj-last {
  font: 400 var(--fs-s)/1 var(--font-ui);
  color: var(--tx-muted);
}
.act-code {
  flex: none;
  width: 26px;
  height: 26px;
  color: var(--tx-muted);
}
.act-code:hover {
  color: var(--tx-primary);
}
.act-code .ic {
  width: 14px;
  height: 14px;
}

.proj-desc {
  font: 400 var(--fs-m)/1.45 var(--font-ui);
  color: var(--tx-secondary);
  margin-bottom: 12px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.proj-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 10px;
  font: 400 var(--fs-s)/1 var(--font-ui);
  color: var(--tx-muted);
}
.proj-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}
.proj-stat b {
  color: var(--tx-primary);
  font-weight: 500;
}
.proj-stat.issues b {
  color: var(--p-orange);
}

/* Liste */
.proj-list.list {
  display: grid;
  gap: 0;
  border-bottom: 1px solid var(--br-subtle);
}
.proj-list.list .proj-card {
  flex-direction: row;
  align-items: center;
  gap: 16px;
  min-height: 56px;
  padding: 8px;
  border-top: 1px solid var(--br-subtle);
  border-radius: 0;
  background: none;
}
.proj-list.list .proj-card:hover {
  background: var(--bg-hover);
}
.proj-list.list .proj-card.selected {
  background: color-mix(in srgb, var(--pc) 10%, transparent);
}
.proj-list.list .proj-head {
  margin-bottom: 0;
  flex: 1;
  min-width: 0;
}
.proj-list.list .proj-desc {
  display: none;
}
.proj-list.list .proj-foot {
  margin-top: 0;
  padding-top: 0;
  flex: none;
  display: flex;
  align-items: center;
  gap: 16px;
}
.proj-list.list .proj-stat.tasks {
  min-width: 96px;
}
.proj-list.list .proj-stat.time {
  min-width: 120px;
}
.proj-list.list .proj-last {
  min-width: 108px;
  text-align: right;
}

@media (max-width: 760px) {
  .proj-list.list .proj-card {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 12px 14px;
  }
  .proj-list.list .proj-foot {
    flex-wrap: wrap;
    gap: 10px;
    justify-content: flex-start;
  }
  .proj-list.list .proj-stat.tasks,
  .proj-list.list .proj-stat.time {
    min-width: 0;
  }
  .proj-list.list .proj-stat.time.sr-hide {
    display: none;
  }
  .proj-list.list .proj-last {
    min-width: 0;
    text-align: left;
    margin-left: auto;
  }
}

@media (min-width: 1001px) {
  .view-inner.proj-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    max-width: none;
    padding: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .proj-split .proj-left {
    min-width: 0;
    padding: 32px 32px 64px 32px;
  }
  .proj-split :deep(.project-aside) {
    position: sticky;
    top: 0;
    align-self: start;
    height: var(--view-h);
  }
}

@media (min-width: 1001px) and (max-width: 1240px) {
  .view-inner.proj-split {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
  /* Neben dem Detailbereich bleibt sonst kein Platz für den Namen. */
  .proj-split .proj-list.list .proj-stat.time,
  .proj-split .proj-list.list .proj-last {
    display: none;
  }
}
</style>
