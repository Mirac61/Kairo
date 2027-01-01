<script setup lang="ts">
import CardText from '@/features/cards/components/CardText.vue'
import type { QuizItem } from '@/lib/study'

// Antworten zum Ankreuzen, im Quiz und bei der Frage auf der Startseite. Mit chosen ist die Frage beantwortet.
defineProps<{ item: QuizItem; chosen?: string }>()
const emit = defineEmits<{ choose: [option: string] }>()
</script>

<template>
  <div class="st-options" role="group" :aria-label="$t('Antworten')" tabindex="-1">
    <button
      v-for="o in item.options"
      :key="o"
      type="button"
      class="st-option"
      :class="{
        right: chosen !== undefined && o === item.q.correct,
        wrong: chosen === o && o !== item.q.correct,
      }"
      :disabled="chosen !== undefined"
      @click="emit('choose', o)"
    >
      <CardText :text="o" />
      <svg v-if="chosen !== undefined && o === item.q.correct" class="ic">
        <use href="#i-check" />
      </svg>
      <svg v-else-if="chosen === o" class="ic"><use href="#i-x" /></svg>
    </button>
  </div>
</template>

<style scoped>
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
</style>
