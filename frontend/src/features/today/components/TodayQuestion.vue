<script setup lang="ts">
import CardText from '@/features/cards/components/CardText.vue'
import StudyOptions from '@/features/study/components/StudyOptions.vue'
import type { QuizItem } from '@/lib/study'

// Erste Frage der kurzen Runde. Eigene Datei, damit der Markdown-Renderer erst nach der Startseite lädt.
defineProps<{ item: QuizItem }>()
const emit = defineEmits<{ answer: [option: string] }>()
</script>

<template>
  <div class="tq">
    <CardText class="tq-q" :text="item.q.question" />
    <StudyOptions class="tq-o" :item="item" @choose="(o) => emit('answer', o)" />
  </div>
</template>

<style scoped>
.tq {
  padding: 4px 0 20px;
}
.tq-q {
  margin-bottom: 12px;
  color: var(--tx-primary);
  font-size: var(--fs-l);
  line-height: 1.5;
}
.tq-o {
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
}
</style>
