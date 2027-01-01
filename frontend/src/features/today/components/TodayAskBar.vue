<script setup lang="ts">
import { ref } from 'vue'
import { askJarvis, jarvisOn } from '@/composables/useJarvis'
import { keys } from '@/lib/keys'

// Schmale Leiste unter der Textspalte; die Antwort kommt im gewohnten Jarvis-Fenster.
const question = ref('')

function submit() {
  askJarvis(question.value)
  question.value = ''
}
</script>

<template>
  <form v-if="jarvisOn" class="ask" @submit.prevent="submit">
    <svg class="ic" aria-hidden="true"><use href="#i-chat" /></svg>
    <label class="sr-only" for="start-ask">{{ $t('Jarvis fragen') }}</label>
    <input
      id="start-ask"
      v-model="question"
      :placeholder="$t('Jarvis fragen …')"
      autocomplete="off"
    />
    <kbd aria-hidden="true">{{ keys('⌘J') }}</kbd>
    <button type="submit" class="btn btn-secondary">{{ $t('Fragen') }}</button>
  </form>
</template>

<style scoped>
.ask {
  position: sticky;
  bottom: 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 40px;
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--br-default);
  border-radius: var(--r-l);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}
.ask:focus-within {
  border-color: var(--a-focus);
}
.ask input {
  flex: 1;
  min-width: 0;
  height: 32px;
  border: 0;
  outline: 0; /* der Rahmen der Leiste zeigt den Fokus */
  background: transparent;
  color: var(--tx-primary);
  font: 400 var(--fs-base) / 1.4 var(--font-ui);
  caret-color: var(--a-focus);
}
.ask kbd {
  color: var(--tx-muted);
  font: 500 var(--fs-s) / 1 var(--font-ui);
}
.ask .ic {
  flex: none;
  color: var(--tx-muted);
}
/* Am Handy liegen hier Tableiste und „+“; Jarvis erreicht man dort über „Mehr“. */
@media (max-width: 699px) {
  .ask {
    display: none;
  }
}
</style>
