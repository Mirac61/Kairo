<script setup lang="ts">
import { computed } from 'vue'
import type { Task } from '@/api/client'
import { isChecking } from '@/composables/useUndo'
import { dayLabel } from '@/lib/dates'
import { t } from '@/lib/i18n'

// Liegengebliebenes ohne Vorwurf: zugeklappt eine Zeile, beim Durchgehen je Aufgabe eine Entscheidung.
const props = defineProps<{
  tasks: Task[]
  open: boolean
  sel: string | null
  projectNames: Map<string, string>
  todayDate?: string
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'select', id: string): void
  (e: 'setDone', task: Task): void
  (e: 'today', task: Task): void
  (e: 'later', task: Task): void
  (e: 'drop', task: Task): void
  (e: 'allToday'): void
}>()

const summary = computed(() => {
  const names = props.tasks
    .slice(0, 2)
    .map((x) => x.title)
    .join(', ')
  const more = props.tasks.length - 2
  return more > 0 ? t('{names} und {n} weitere. Keine Eile.', { names, n: more }) : names
})
const since = (x: Task) =>
  x.planned_date && props.todayDate ? dayLabel(x.planned_date, props.todayDate) : ''
</script>

<template>
  <section v-if="tasks.length" class="start-part">
    <div class="start-ph">
      <h2>{{ $t('Liegt noch da') }}</h2>
      <span class="start-count">{{ tasks.length }}</span>
      <div class="start-act">
        <button
          v-if="open && tasks.length > 1"
          type="button"
          class="btn btn-ghost"
          @click="emit('allToday')"
        >
          {{ $t('Alle auf heute') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          :aria-expanded="open"
          @click="emit('update:open', !open)"
        >
          {{ open ? $t('Schließen') : $t('Durchgehen') }}
        </button>
      </div>
    </div>

    <p v-if="!open" class="start-note">{{ summary }}</p>
    <ul v-else class="start-rows">
      <li
        v-for="x in tasks"
        :key="x.id"
        class="st-row wrap leftover"
        :class="{ sel: sel === x.id }"
        @click="emit('select', x.id)"
      >
        <button
          type="button"
          class="cb ring"
          :class="{ 'is-checking': isChecking(x.id) }"
          role="checkbox"
          :aria-checked="isChecking(x.id)"
          :aria-label="$t('{title} erledigt', { title: x.title })"
          @click.stop="emit('setDone', x)"
        ></button>
        <span class="st-row-t">
          <span class="t" :title="x.title">{{ x.title }}</span>
        </span>
        <span class="st-meta st-col-p">{{ projectNames.get(x.project_id ?? '') }}</span>
        <span class="st-meta st-num">{{ since(x) }}</span>
        <span class="leftover-acts">
          <button type="button" class="btn btn-secondary" @click.stop="emit('today', x)">
            {{ $t('Heute') }}
          </button>
          <button type="button" class="btn btn-secondary" @click.stop="emit('later', x)">
            {{ $t('Nächste Woche') }}
          </button>
          <button type="button" class="btn btn-ghost" @click.stop="emit('drop', x)">
            {{ $t('Loslassen') }}
          </button>
        </span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Die Entscheidungen stehen hier immer da, deshalb als eigene Zeile unter dem Titel. */
.leftover {
  flex-wrap: wrap;
  row-gap: 0;
}
.leftover-acts {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  width: 100%;
  padding-bottom: 12px;
}
</style>
