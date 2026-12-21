<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  api,
  isOpen,
  listProjects,
  listResources,
  listTasks,
  type Project,
  type Resource,
  type Task,
} from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import Skeleton from '@/components/Skeleton.vue'
import { useLiveEvents } from '@/composables/useLiveEvents'
import { useLoader } from '@/composables/useLoader'
import { daysAgo, ymd } from '@/lib/dates'
import { t } from '@/lib/i18n'
import { examIn, isStale, orderOverview } from '@/lib/overview'
import { projectColor } from '@/lib/projectColor'
import { projectIconOf } from '@/lib/projectIcons'

const projects = ref<Project[]>([])
const tasks = ref<Task[]>([])
const resources = ref<Resource[]>([])
const last = ref<Record<string, number>>({})
const today = ymd(new Date())
const now = Date.now()

const { error, loaded, load } = useLoader(async () => {
  const [ps, ts, rs, stats] = await Promise.all([
    listProjects(),
    listTasks(),
    listResources(),
    api<{ project_id: string; last_active_at: string }[]>('/projects/stats'),
  ])
  projects.value = ps
  tasks.value = ts
  resources.value = rs
  last.value = Object.fromEntries(stats.map((s) => [s.project_id, Date.parse(s.last_active_at)]))
})
onMounted(load)
useLiveEvents(load)

const cards = computed(() =>
  orderOverview(
    projects.value.filter((p) => p.status === 'ACTIVE'),
    last.value,
    today,
  ),
)
const modules = computed(() => cards.value.filter((p) => p.kind === 'MODULE'))
const rest = computed(() => cards.value.filter((p) => p.kind !== 'MODULE'))

const openTasks = (id: string) => tasks.value.filter((x) => x.project_id === id && isOpen(x))
const docs = (id: string) => resources.value.filter((r) => r.project_id === id).slice(0, 3)
const stale = (p: Project) => isStale(last.value[p.id], now)

function exam(p: Project): string {
  const d = examIn(p.exam_date, today)
  if (d === null) return ''
  if (d < 0) return t('Prüfung vorbei')
  if (d === 0) return t('Prüfung heute')
  return t('Prüfung in {n} Tagen', { n: d })
}

function activity(p: Project): string {
  const l = last.value[p.id]
  return l
    ? t('Zuletzt {when}', { when: daysAgo(ymd(new Date(l)), today) })
    : t('Noch nie bearbeitet')
}

function meta(p: Project): string {
  return [p.semester, p.credits ? `${p.credits} ECTS` : ''].filter(Boolean).join(' · ')
}

const href = (r: Resource) =>
  r.type === 'URL'
    ? r.target
    : r.type === 'NOTE'
      ? `/notes?open=${encodeURIComponent(r.target)}`
      : ''
</script>

<template>
  <div class="view-inner">
    <PageHeader :title="$t('Übersicht')" />
    <div v-if="error" class="badge" role="alert">{{ error }}</div>
    <Skeleton v-if="!loaded" kind="cards" />
    <div v-else-if="!cards.length" class="empty-cta">
      <p class="v-sub">{{ $t('Noch keine Module oder Projekte.') }}</p>
      <RouterLink class="btn" to="/projects">{{ $t('Zu den Projekten') }}</RouterLink>
    </div>

    <template v-else>
      <template
        v-for="group in [
          { key: 'm', title: t('Module'), list: modules },
          { key: 'p', title: t('Projekte'), list: rest },
        ]"
        :key="group.key"
      >
        <section v-if="group.list.length" class="ov-section">
          <h2 class="ov-h">{{ group.title }}</h2>
          <div class="ov-grid">
            <article
              v-for="p in group.list"
              :key="p.id"
              class="ov-card"
              :class="{ stale: stale(p) }"
              :style="{ '--pc': projectColor(p.id) }"
            >
              <RouterLink class="ov-head" :to="{ path: '/projects', query: { project: p.id } }">
                <svg class="ic" aria-hidden="true"><use :href="`#${projectIconOf(p)}`" /></svg>
                <span class="ov-name">{{ p.name }}</span>
              </RouterLink>
              <div v-if="meta(p)" class="ov-meta">{{ meta(p) }}</div>
              <div v-if="exam(p)" class="ov-exam">{{ exam(p) }}</div>

              <ul v-if="openTasks(p.id).length" class="ov-list">
                <li v-for="x in openTasks(p.id).slice(0, 3)" :key="x.id">{{ x.title }}</li>
                <li v-if="openTasks(p.id).length > 3" class="ov-more">
                  {{ $t('+ {n} weitere Aufgaben', { n: openTasks(p.id).length - 3 }) }}
                </li>
              </ul>
              <div v-else class="ov-meta">{{ $t('Keine offenen Aufgaben') }}</div>

              <ul v-if="docs(p.id).length" class="ov-list ov-docs">
                <li v-for="r in docs(p.id)" :key="r.id">
                  <a
                    v-if="href(r)"
                    :href="href(r)"
                    :target="r.type === 'URL' ? '_blank' : undefined"
                    rel="noopener"
                    >{{ r.label || r.target }}</a
                  >
                  <span v-else>{{ r.label || r.target }}</span>
                </li>
              </ul>

              <div class="ov-foot">{{ activity(p) }}</div>
            </article>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.ov-section {
  margin-top: 20px;
}
.ov-h {
  font: 600 var(--fs-base)/1.3 var(--font-ui);
  color: var(--tx-secondary);
  margin: 0 0 10px;
}
.ov-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.ov-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--pc);
  border-radius: var(--r-m);
  background: var(--bg-elevated, transparent);
}
.ov-card.stale .ov-foot {
  color: var(--p-orange);
}
.ov-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--tx-primary);
  font-weight: 600;
  text-decoration: none;
}
.ov-head .ic {
  color: var(--pc);
}
.ov-meta,
.ov-foot,
.ov-more {
  color: var(--tx-muted);
  font-size: var(--fs-s);
}
.ov-exam {
  color: var(--tx-primary);
  font-size: var(--fs-s);
  font-weight: 600;
}
.ov-list {
  margin: 0;
  padding-left: 16px;
  font-size: var(--fs-m);
  color: var(--tx-secondary);
}
.ov-docs {
  list-style: none;
  padding-left: 0;
}
.ov-docs a {
  color: var(--tx-secondary);
}
.ov-foot {
  margin-top: auto;
  padding-top: 6px;
}
</style>
