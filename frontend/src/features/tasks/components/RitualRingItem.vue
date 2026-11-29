<script setup lang="ts">
import type { Habit } from '@/api/client'

defineProps<{
  habit: Habit
  icon: string
  ratio: number
  isCounted: boolean
  stat: string
  days: { d: string; on: boolean }[]
  ringSize: number
  busy: boolean
}>()

const emit = defineEmits<{
  click: [e: MouseEvent]
  decrement: []
  edit: []
}>()
</script>

<template>
  <div class="rr-item">
    <button
      type="button"
      class="rr-btn"
      :class="{
        'is-done': ratio >= 1,
        'is-part': ratio > 0 && ratio < 1,
      }"
      :disabled="busy"
      :aria-pressed="!isCounted ? ratio >= 1 : undefined"
      :aria-label="`${habit.name} (${stat})`"
      :title="isCounted ? $t('Linksklick +1 · Rechtsklick / Shift −1') : habit.name"
      @click="emit('click', $event)"
      @contextmenu.prevent="emit('decrement')"
    >
      <span class="rr-ring" :style="{ width: `${ringSize}px`, height: `${ringSize}px` }">
        <!-- Zähl-Gewohnheiten: der Rahmen füllt sich anteilig -->
        <svg v-if="ratio > 0 && ratio < 1" class="rr-svg" viewBox="0 0 44 44" aria-hidden="true">
          <rect
            class="rr-arc"
            x="1"
            y="1"
            width="42"
            height="42"
            rx="11"
            pathLength="100"
            stroke-dasharray="100"
            :stroke-dashoffset="100 * (1 - ratio)"
          />
        </svg>
        <svg class="rr-ic" aria-hidden="true"><use :href="`#${icon}`" /></svg>
      </span>
      <span class="rr-meta">
        <span class="rr-name">{{ habit.name }}</span>
        <span class="rr-stat">{{ stat }}</span>
      </span>
      <span class="rr-dashes" aria-hidden="true">
        <i v-for="day in days" :key="day.d" :class="{ on: day.on }"></i>
      </span>
    </button>
    <button
      type="button"
      class="rr-edit"
      :aria-label="$t('„{name}“ bearbeiten', { name: habit.name })"
      @click.stop="emit('edit')"
    >
      <svg class="ic" aria-hidden="true"><use href="#i-pen" /></svg>
    </button>
  </div>
</template>

<style scoped>
.rr-item {
  position: relative;
  flex-shrink: 0;
  width: 112px;
  display: flex;
  justify-content: center;
}
:global(.rr-grid) .rr-item {
  width: auto;
}
.rr-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background: none;
  border: none;
  padding: 2px 4px;
  color: inherit;
  cursor: pointer;
  min-width: 92px;
  text-decoration: none;
}
.rr-btn:focus-visible {
  outline: 1px solid var(--a-blue-hi);
  outline-offset: 4px;
  border-radius: var(--r-s);
}
.rr-ring {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-l);
  border: 1.5px solid var(--br-default);
  box-sizing: border-box;
  transition:
    transform var(--dur) var(--ease),
    background-color var(--dur) var(--ease),
    border-color var(--dur) var(--ease);
}
.rr-btn:hover .rr-ring {
  border-color: var(--br-strong);
}
.rr-btn:active .rr-ring {
  transform: scale(0.96);
}
.rr-btn.is-done .rr-ring {
  background: var(--a-blue-hi);
  border-color: var(--a-blue-hi);
}
.rr-svg {
  position: absolute;
  inset: -1.5px;
  width: calc(100% + 3px);
  height: calc(100% + 3px);
}
.rr-arc {
  fill: none;
  stroke: var(--a-blue-hi);
  stroke-width: 2;
  stroke-linecap: round;
  transition: stroke-dashoffset var(--dur-fold) var(--ease-fold);
}
.rr-ic {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--tx-secondary);
  transition: color var(--dur) var(--ease);
  position: relative;
  z-index: 1;
}
.rr-btn.is-part .rr-ic {
  color: var(--tx-primary);
}
.rr-btn.is-done .rr-ic {
  color: var(--bg-0);
}
.rr-meta {
  display: flex;
  align-items: baseline;
  gap: 5px;
  max-width: 112px;
}
.rr-name {
  font-size: var(--fs-s);
  font-weight: 500;
  color: var(--tx-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rr-btn.is-done .rr-name {
  color: var(--tx-primary);
}
.rr-stat {
  font-size: var(--fs-xs);
  color: var(--tx-muted);
}
.rr-dashes {
  display: flex;
  align-items: center;
  gap: 3px;
}
.rr-dashes i {
  display: block;
  width: 10px;
  height: 3px;
  border-radius: 2px; /* Feinwert: Tagesstrich */
  background: var(--br-default);
}
.rr-dashes i.on {
  background: var(--tx-secondary);
}
.rr-edit {
  position: absolute;
  top: -2px;
  right: 8px;
  width: 22px;
  height: 22px;
  border-radius: var(--r-s);
  border: 1px solid var(--br-default);
  background: var(--bg-1);
  color: var(--tx-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  cursor: pointer;
  transition:
    opacity var(--dur) var(--ease),
    color var(--dur) var(--ease);
}
.rr-item:hover .rr-edit,
.rr-edit:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .rr-edit {
    opacity: 1;
  }
}
.rr-edit:hover {
  color: var(--tx-primary);
}
.rr-edit .ic {
  width: 11px;
  height: 11px;
}
</style>
