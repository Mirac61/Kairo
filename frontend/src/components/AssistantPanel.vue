<script lang="ts">
import { ref } from 'vue'
import type { AssistantProposal } from '@/api/client'

// Verlauf bleibt beim Schließen erhalten, aber nur im Speicher (Neuladen leert ihn).
interface Proposal extends AssistantProposal {
  state: 'open' | 'busy' | 'done' | 'rejected' | 'error'
  note?: string
}
interface Entry {
  role: 'user' | 'assistant'
  text: string
  proposals?: Proposal[]
}
const entries = ref<Entry[]>([])
</script>

<script setup lang="ts">
import { nextTick, onMounted } from 'vue'
import {
  assistantChat,
  confirmAssistantAction,
  errorMessage,
  rejectAssistantAction,
} from '@/api/client'
import { vDialog } from '@/lib/dialog'

// ⌘J: Jarvis. Antworten erscheinen als reiner Text (kein HTML, keine Links, keine Bilder),
// damit eingeschleuste Inhalte nichts nachladen können. Schreibaktionen sind nur Vorschläge,
// die hier per Klick bestätigt werden; das Backend führt sie erst dann aus.
const emit = defineEmits<{ close: [] }>()

const draft = ref('')
const busy = ref(false)
const error = ref('')
const input = ref<HTMLTextAreaElement>()
const list = ref<HTMLElement>()

const scrollDown = () => nextTick(() => list.value?.scrollTo({ top: list.value.scrollHeight }))
onMounted(() => {
  input.value?.focus()
  void scrollDown()
})

async function send() {
  const text = draft.value.trim()
  if (!text || busy.value) return
  error.value = ''
  entries.value.push({ role: 'user', text })
  draft.value = ''
  busy.value = true
  void scrollDown()
  try {
    // Nur Text geht zurück ans Backend; Verlauf auf die letzten 40 Nachrichten begrenzt (Backend-Limit),
    // beginnend mit einer Nutzernachricht.
    let history = entries.value.slice(-40).map(({ role, text }) => ({ role, text }))
    while (history[0]?.role === 'assistant') history = history.slice(1)
    const r = await assistantChat(history)
    entries.value.push({
      role: 'assistant',
      text: r.reply.trim() || '…',
      proposals: r.proposals.map((p) => ({ ...p, state: 'open' as const })),
    })
  } catch (e) {
    entries.value.pop()
    draft.value = text
    error.value = errorMessage(e)
  } finally {
    busy.value = false
    void scrollDown()
    void nextTick(() => input.value?.focus())
  }
}

async function decide(p: Proposal, ok: boolean) {
  p.state = 'busy'
  try {
    if (ok) await confirmAssistantAction(p.id)
    else await rejectAssistantAction(p.id)
    p.state = ok ? 'done' : 'rejected'
  } catch (e) {
    p.state = 'error'
    p.note = errorMessage(e)
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void send()
  }
}

function clear() {
  entries.value = []
  error.value = ''
  input.value?.focus()
}
</script>

<template>
  <div v-dialog="() => emit('close')" class="overlay open" @mousedown.self="emit('close')">
    <div class="dialog jv" :aria-label="$t('Jarvis')">
      <div class="jv-head">
        <strong>Jarvis</strong>
        <span class="jv-hint">{{ $t('Änderungen erst nach deiner Bestätigung') }}</span>
        <button v-if="entries.length" type="button" class="btn btn-ghost jv-sm" @click="clear">
          {{ $t('Verlauf leeren') }}
        </button>
        <kbd class="key" aria-hidden="true">esc</kbd>
      </div>
      <div ref="list" class="jv-list" aria-live="polite">
        <p v-if="!entries.length" class="jv-empty">
          {{ $t('Frag z. B. „Was steht heute an?“ oder „Plane morgen 2 Stunden Statistik ein“.') }}
        </p>
        <div v-for="(e, i) in entries" :key="i" class="jv-msg" :class="e.role">
          <div class="jv-text">{{ e.text }}</div>
          <div v-for="p in e.proposals" :key="p.id" class="jv-prop" :class="`is-${p.state}`">
            <span class="jv-sum">{{ p.summary }}</span>
            <template v-if="p.state === 'open' || p.state === 'busy'">
              <button
                type="button"
                class="btn btn-primary jv-sm"
                :disabled="p.state === 'busy'"
                @click="decide(p, true)"
              >
                {{ $t('Ausführen') }}
              </button>
              <button
                type="button"
                class="btn btn-ghost jv-sm"
                :disabled="p.state === 'busy'"
                @click="decide(p, false)"
              >
                {{ $t('Verwerfen') }}
              </button>
            </template>
            <span v-else class="jv-state">{{
              p.state === 'done'
                ? $t('Ausgeführt')
                : p.state === 'rejected'
                  ? $t('Verworfen')
                  : p.note
            }}</span>
          </div>
        </div>
        <div v-if="busy" class="jv-msg assistant jv-wait">{{ $t('Jarvis denkt nach …') }}</div>
      </div>
      <p v-if="error" class="jv-err" role="alert">{{ error }}</p>
      <div class="jv-foot">
        <textarea
          ref="input"
          v-model="draft"
          class="jv-input"
          rows="2"
          maxlength="8000"
          :placeholder="$t('Nachricht an Jarvis …')"
          :aria-label="$t('Nachricht an Jarvis')"
          @keydown="onKey"
        ></textarea>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="busy || !draft.trim()"
          @click="send"
        >
          {{ $t('Senden') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.jv {
  width: 640px;
  padding: 0;
  display: flex;
  flex-direction: column;
  max-height: min(80vh, 720px);
  overflow: hidden;
}
.jv-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--br-subtle, var(--br-default));
}
.jv-hint {
  flex: 1;
  color: var(--tx-muted);
  font-size: 12px;
}
.jv-list {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.jv-empty,
.jv-wait {
  color: var(--tx-muted);
  font-size: 13px;
}
.jv-msg {
  max-width: 85%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jv-msg.user {
  align-self: flex-end;
}
.jv-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 8px 12px;
  border-radius: var(--r-m, 10px);
  background: var(--bg-2);
  color: var(--tx-primary);
  font: 400 14px/1.45 var(--font-ui);
}
.jv-msg.user .jv-text {
  background: var(--bg-selected);
}
.jv-prop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--br-default);
  border-radius: var(--r-m, 10px);
  font-size: 13px;
}
.jv-sum {
  flex: 1 1 200px;
  overflow-wrap: anywhere;
}
.jv-state {
  color: var(--tx-muted);
}
.jv-prop.is-error .jv-state {
  color: var(--a-red);
}
.jv-err {
  margin: 0;
  padding: 0 14px 8px;
  color: var(--a-red);
  font-size: 13px;
}
.jv-foot {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  padding: 10px 14px;
  border-top: 1px solid var(--br-subtle, var(--br-default));
}
.jv-sm {
  height: 28px;
  padding: 0 10px;
}
.jv-input {
  flex: 1;
  resize: none;
  border: 1px solid var(--br-default);
  border-radius: var(--r-s, 6px);
  padding: 8px 10px;
  background: transparent;
  color: var(--tx-primary);
  font: 400 14px/1.4 var(--font-ui);
}
</style>
