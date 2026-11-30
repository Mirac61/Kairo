<script setup lang="ts">
import { computed } from 'vue'
import type { Task } from '@/api/client'
import type { Block } from '@/composables/useHome'
import { isChecking, keepRowHeight } from '@/composables/useUndo'
import { dayLabel, dur, hm } from '@/lib/dates'

// „Danach“: die übrigen Aufgaben von heute, auf Wunsch auch die nächsten Tage.
const props = defineProps<{
  tasks: Task[]
  upcoming: Task[]
  showSoon: boolean
  sel: string | null
  todayDate?: string
  projectNames: Map<string, string>
  blocks: Block[]
  canPin: boolean
}>()

const emit = defineEmits<{
  (e: 'update:showSoon', value: boolean): void
  (e: 'select', id: string): void
  (e: 'pin', task: Task): void
  (e: 'setDone', task: Task): void
  (e: 'toggleTimer', task: Task): void
  (e: 'togglePlan', task: Task): void
}>()

const rows = computed(() => (props.showSoon ? [...props.tasks, ...props.upcoming] : props.tasks))
const later = computed(() => new Set(props.upcoming.map((x) => x.id)))
const startOf = (x: Task) => props.blocks.find((b) => b.task?.id === x.id)?.start

// Rechte Spalte: bei Späterem der Tag, heute die Uhrzeit oder die geschätzte Dauer.
function meta(x: Task): string {
  if (later.value.has(x.id)) {
    const day = x.planned_date || x.due_at?.slice(0, 10)
    return day && props.todayDate ? dayLabel(day, props.todayDate) : ''
  }
  const start = startOf(x)
  if (start !== undefined) return hm(start)
  return x.estimated_minutes ? dur(x.estimated_minutes) : ''
}
</script>

<template>
  <section v-if="tasks.length || upcoming.length" class="start-part">
    <div class="start-ph">
      <h2>{{ $t('Danach') }}</h2>
      <span v-if="tasks.length" class="start-count">{{ tasks.length }}</span>
    </div>

    <TransitionGroup
      v-if="rows.length"
      tag="ul"
      name="row"
      class="start-rows"
      @before-leave="keepRowHeight"
    >
      <!-- Ein Klick in die Zeile wählt nur aus; nach oben holt allein der eigene Knopf. -->
      <li
        v-for="x in rows"
        :key="x.id"
        class="st-row"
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
        <span class="st-meta st-num">{{ meta(x) }}</span>
        <span class="st-row-acts">
          <button
            v-if="canPin && !later.has(x.id)"
            type="button"
            class="btn btn-secondary"
            @click.stop="emit('pin', x)"
          >
            {{ $t('Nach oben holen') }}
          </button>
          <button type="button" class="btn btn-secondary" @click.stop="emit('toggleTimer', x)">
            {{ $t('Starten') }}
          </button>
          <button type="button" class="btn btn-secondary" @click.stop="emit('togglePlan', x)">
            {{ x.planned_start_at ? $t('Aus dem Plan') : $t('Einplanen') }}
          </button>
        </span>
      </li>
    </TransitionGroup>

    <div v-if="upcoming.length" class="start-more">
      <button
        type="button"
        class="start-toggle"
        :aria-expanded="showSoon"
        @click="emit('update:showSoon', !showSoon)"
      >
        {{ showSoon ? $t('Demnächst ausblenden') : $t('Demnächst: {n}', { n: upcoming.length }) }}
      </button>
    </div>
  </section>
</template>
