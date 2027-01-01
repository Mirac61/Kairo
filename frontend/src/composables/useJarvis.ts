// Jarvis gehört App.vue (⌘J, Panel). Hier liegt der Zustand, damit auch die Startseite eine Frage
// hineinreichen kann, ohne einen zweiten Chat zu bauen.
import { ref } from 'vue'

export const jarvisOn = ref(false) // nur wenn das Backend ihn anbietet
export const jarvisOpen = ref(false)
export const jarvisQuestion = ref('') // wird beim Öffnen des Panels abgeschickt

export function askJarvis(question: string) {
  jarvisQuestion.value = question.trim()
  jarvisOpen.value = true
}
