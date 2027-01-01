<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { errorMessage, generateStudy, type StudyTopic } from '@/api/client'
import CardText from '@/features/cards/components/CardText.vue'
import { t } from '@/lib/i18n'
import { store } from '@/lib/storage'
import { parseRun, quizKey } from '@/lib/study'

// Überblick zu einer Datei, neben ihr zum Lesen. Das Quiz selbst läuft auf einer eigenen Seite (StudyQuiz.vue).
const props = defineProps<{
  topic: StudyTopic
  moduleId: string
  jarvis: boolean
  exams: number // Altklausuren im Ordner des Moduls
}>()
const emit = defineEmits<{ changed: [] }>()
const router = useRouter()

const busy = ref(false)
const error = ref('')
const key = quizKey(props.topic.id)
// Ein fertiges Quiz mit gespeichertem Ergebnis setzt man nicht fort.
const paused = computed(() => {
  const run = props.topic.content && parseRun(store.get(key), props.topic.content.questions)
  return !!run && !(run.done && run.due)
})

const resume = () =>
  router.push({ path: '/study', query: { module: props.moduleId, quiz: props.topic.id } })
function restart() {
  store.set(key, '')
  return resume()
}

async function generate() {
  if (
    props.topic.content &&
    !confirm(t('Das gespeicherte Quiz wird durch ein neues ersetzt. Fortfahren?'))
  )
    return
  busy.value = true
  error.value = ''
  try {
    await generateStudy(props.topic.id)
    emit('changed')
  } catch (e) {
    error.value = errorMessage(e)
  }
  busy.value = false
}
</script>

<template>
  <article class="st">
    <h2 class="st-title">{{ topic.name }}</h2>
    <p v-if="error" class="st-err" role="alert">{{ error }}</p>
    <div class="st-actions">
      <button
        v-if="topic.content"
        type="button"
        class="btn btn-primary"
        :disabled="busy"
        @click="paused ? resume() : restart()"
      >
        {{ paused ? $t('Quiz fortsetzen') : $t('Quiz starten') }}
      </button>
      <button v-if="paused" type="button" class="btn btn-ghost" :disabled="busy" @click="restart">
        {{ $t('Von vorn beginnen') }}
      </button>
      <button
        v-if="jarvis"
        type="button"
        class="btn"
        :class="topic.content ? 'btn-ghost' : 'btn-primary'"
        :disabled="busy"
        @click="generate"
      >
        {{ topic.content ? $t('Neu erstellen') : $t('Überblick und Quiz erstellen') }}
      </button>
    </div>
    <p v-if="!topic.content" class="st-hint">
      {{
        jarvis
          ? $t(
              'Jarvis liest die Datei und schreibt einen Überblick, 12 Fragen und 6 Aufgaben. Dafür geht der Inhalt an Claude (Anthropic).',
            )
          : $t(
              'Jarvis ist nicht eingerichtet (API-Key fehlt). Die Unterlagen kannst du trotzdem lesen.',
            )
      }}
    </p>
    <p v-if="jarvis && !topic.content?.exam_style" class="st-hint">
      {{
        exams
          ? $t(
              'Die Aufgaben richten sich nach deinen Altklausuren ({n}). Auch die gehen dafür einmal an Claude.',
              { n: exams },
            )
          : $t(
              'Liegen Altklausuren im Ordner des Fachs, stellt Jarvis die Aufgaben in deren Stil. Der Datei- oder Ordnername muss „Klausur“ oder „Prüfung“ enthalten.',
            )
      }}
      <template v-if="topic.content && exams">{{ $t('Dafür einmal „Neu erstellen“.') }}</template>
    </p>
    <p v-else-if="topic.content?.exam_style" class="st-hint">
      {{ $t('Mit Aufgaben im Stil deiner Altklausuren.') }}
    </p>
    <p v-if="busy" class="st-hint" role="status">
      <b>{{ $t('Jarvis liest die Datei …') }}</b>
      {{
        $t(
          'Das dauert bis zu ein paar Minuten. Du kannst die Seite verlassen, das Ergebnis wird gespeichert.',
        )
      }}
    </p>
    <CardText v-if="topic.content" class="st-text" :text="topic.content.overview" />
  </article>
</template>

<style scoped>
.st {
  max-width: 720px;
  padding: 0 8px 48px;
}
.st-title {
  font: 600 var(--fs-l)/1.3 var(--font-ui);
  margin: 4px 0 12px;
  overflow-wrap: anywhere;
}
.st-text {
  margin-top: 16px;
  font-size: var(--fs-base);
  line-height: 1.65;
}
.st-hint {
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
.st-err {
  color: var(--p-red);
}
.st-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 16px;
}
</style>
