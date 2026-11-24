<script lang="ts">
import { ref, watch } from 'vue'
import type { AssistantProposal } from '@/api/client'

// Verlauf überlebt Schließen und Neuladen, aber nur im Tab (sessionStorage) und höchstens KEEP Einträge.
interface Proposal extends AssistantProposal {
  state: 'open' | 'busy' | 'done' | 'rejected' | 'expired' | 'error'
  note?: string
  at?: number
  link?: { path: string; query?: Record<string, string> }
}
interface Entry {
  role: 'user' | 'assistant'
  text: string
  proposals?: Proposal[]
}
const KEY = 'kairo.jarvis'
const KEEP = 60
// Backend vergisst Vorschläge nach 15 min (und beim Neustart); etwas früher als abgelaufen zeigen.
const TTL = 14 * 60_000

function load(): Entry[] {
  try {
    const list = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Entry[]
    const now = Date.now()
    for (const e of list)
      for (const p of e.proposals ?? [])
        // „busy“ beim Neuladen: unklar, ob es lief, also nicht noch einmal anbieten.
        if (p.state === 'busy' || (p.state === 'open' && now - (p.at ?? 0) > TTL))
          p.state = 'expired'
    return list
  } catch {
    return []
  }
}
const entries = ref<Entry[]>(load())
watch(
  entries,
  (v) => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(v.slice(-KEEP)))
    } catch {
      /* privater Modus */
    }
  },
  { deep: true },
)

// Beim Abmelden: Verlauf enthält eigene Daten, darf nicht im Tab bleiben.
export function clearJarvis() {
  entries.value = []
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted } from 'vue'
import {
  assistantChat,
  confirmAssistantAction,
  errorMessage,
  getAssistantStatus,
  rejectAssistantAction,
} from '@/api/client'
import { ymd } from '@/lib/dates'
import { vDialog } from '@/lib/dialog'
import { t } from '@/lib/i18n'

// ⌘J: Jarvis. Antworten erscheinen als reiner Text (kein HTML, keine Links, keine Bilder),
// damit eingeschleuste Inhalte nichts nachladen können. Schreibaktionen sind nur Vorschläge,
// die hier per Klick bestätigt werden; das Backend führt sie erst dann aus.
const emit = defineEmits<{ close: [] }>()

const draft = ref('')
const busy = ref(false)
const error = ref('')
const input = ref<HTMLTextAreaElement>()
const list = ref<HTMLElement>()
const budget = ref<number | null>(null)
let ctl: AbortController | null = null

// Nur lesende Fragen: ein Klick schickt sie sofort ab, ohne etwas anzulegen.
const examples = [
  'Was steht heute an?',
  'Was ist diese Woche fällig?',
  'Welche Gewohnheiten sind heute noch offen?',
]

const scrollDown = () => nextTick(() => list.value?.scrollTo({ top: list.value.scrollHeight }))
function loadBudget() {
  getAssistantStatus().then(
    (s) =>
      (budget.value =
        s.daily_tokens > 0
          ? Math.min(100, Math.round((s.tokens_today / s.daily_tokens) * 100))
          : null),
    () => (budget.value = null),
  )
}
onMounted(() => {
  input.value?.focus()
  void scrollDown()
  loadBudget()
})

async function send(text = draft.value.trim()) {
  if (!text || busy.value) return
  error.value = ''
  entries.value.push({ role: 'user', text })
  draft.value = ''
  busy.value = true
  ctl = new AbortController()
  const signal = ctl.signal
  void scrollDown()
  try {
    // Nur Text geht zurück ans Backend; Verlauf auf die letzten 40 Nachrichten begrenzt (Backend-Limit),
    // beginnend mit einer Nutzernachricht.
    let history = entries.value.slice(-40).map(({ role, text }) => ({ role, text }))
    while (history[0]?.role === 'assistant') history = history.slice(1)
    const r = await assistantChat(history, signal)
    const at = Date.now()
    entries.value.push({
      role: 'assistant',
      text: r.reply.trim() || '…',
      proposals: r.proposals.map((p) => ({ ...p, state: 'open' as const, at })),
    })
  } catch (e) {
    entries.value.pop()
    draft.value = text
    if (!signal.aborted) error.value = errorMessage(e)
  } finally {
    ctl = null
    busy.value = false
    loadBudget()
    void scrollDown()
    void nextTick(() => input.value?.focus())
  }
}

// Abbrechen: Nachricht wandert zurück ins Eingabefeld; der Server bricht die Claude-Anfrage dann auch ab.
const cancel = () => ctl?.abort()

// Wohin „Öffnen“ nach dem Ausführen springt.
function linkFor(tool: string, res: unknown): Proposal['link'] {
  const r = (res ?? {}) as { id?: string; start_at?: string }
  if ((tool === 'create_task' || tool === 'update_task') && r.id)
    return { path: '/tasks', query: { task: r.id } }
  if (tool === 'create_event' && r.start_at)
    return { path: '/calendar', query: { date: ymd(new Date(r.start_at)) } }
  if (tool === 'complete_habit') return { path: '/habits' }
}

async function decide(p: Proposal, ok: boolean) {
  p.state = 'busy'
  try {
    if (ok) p.link = linkFor(p.tool, (await confirmAssistantAction(p.id)).result)
    else await rejectAssistantAction(p.id)
    p.state = ok ? 'done' : 'rejected'
  } catch (e) {
    p.state = 'error'
    p.note = errorMessage(e)
  }
}

// Nacheinander, damit jeder Vorschlag seinen eigenen Zustand (auch Fehler) behält.
async function decideAll(e: Entry) {
  for (const p of open(e)) await decide(p, true)
}
const open = (e: Entry) => (e.proposals ?? []).filter((p) => p.state === 'open')

const stateText = computed<Record<string, string>>(() => ({
  done: t('Ausgeführt'),
  rejected: t('Verworfen'),
  expired: t('Abgelaufen, frag Jarvis noch einmal'),
}))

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
        <span
          v-if="budget !== null"
          class="jv-budget"
          :class="{ low: budget >= 80 }"
          :title="$t('Heute verbrauchter Anteil des Tagesbudgets')"
          >{{ $t('{n} % Budget', { n: budget }) }}</span
        >
        <button v-if="entries.length" type="button" class="btn btn-ghost jv-sm" @click="clear">
          {{ $t('Verlauf leeren') }}
        </button>
        <kbd class="key" aria-hidden="true">esc</kbd>
      </div>
      <div ref="list" class="jv-list" aria-live="polite">
        <div v-if="!entries.length" class="jv-empty">
          <p>{{ $t('Jarvis kennt deine Aufgaben, Termine und Gewohnheiten.') }}</p>
          <div class="jv-chips">
            <button
              v-for="q in examples"
              :key="q"
              type="button"
              class="jv-chip"
              :disabled="busy"
              @click="send($t(q))"
            >
              {{ $t(q) }}
            </button>
          </div>
          <p>
            {{ $t('Jarvis kann auch planen, z. B. „Plane morgen 2 Stunden Statistik ein“.') }}
          </p>
        </div>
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
              p.state === 'error' ? p.note : stateText[p.state]
            }}</span>
            <RouterLink
              v-if="p.state === 'done' && p.link"
              :to="p.link"
              class="btn btn-ghost jv-sm"
              @click="emit('close')"
              >{{ $t('Öffnen') }}</RouterLink
            >
          </div>
          <button
            v-if="open(e).length > 1"
            type="button"
            class="btn btn-ghost jv-sm jv-all"
            @click="decideAll(e)"
          >
            {{ $t('Alle {n} ausführen', { n: open(e).length }) }}
          </button>
        </div>
        <div v-if="busy" class="jv-msg assistant jv-wait">{{ $t('Jarvis denkt nach …') }}</div>
      </div>
      <p v-if="error" class="jv-err" role="alert">{{ error }}</p>
      <div class="jv-foot">
        <textarea
          ref="input"
          v-model="draft"
          class="jv-input"
          rows="1"
          maxlength="8000"
          :placeholder="$t('Nachricht an Jarvis …')"
          :aria-label="$t('Nachricht an Jarvis')"
          @keydown="onKey"
        ></textarea>
        <button v-if="busy" type="button" class="btn btn-ghost" @click="cancel">
          {{ $t('Abbrechen') }}
        </button>
        <button
          v-else
          type="button"
          class="btn btn-primary"
          :disabled="!draft.trim()"
          @click="send()"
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
  min-width: 0;
  color: var(--tx-muted);
  font-size: 12px;
}
.jv-budget {
  margin-left: auto;
  color: var(--tx-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.jv-budget.low {
  color: var(--a-red);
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
.jv-empty p {
  margin: 0;
}
.jv-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0 14px;
}
.jv-chip {
  padding: 6px 12px;
  border: 1px solid var(--br-default);
  border-radius: 999px;
  background: transparent;
  color: var(--tx-primary);
  font: 400 13px/1.3 var(--font-ui);
  cursor: pointer;
}
.jv-chip:hover {
  background: var(--bg-2);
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
.jv-prop.is-done,
.jv-prop.is-rejected,
.jv-prop.is-expired {
  color: var(--tx-muted);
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
.jv-all {
  align-self: flex-start;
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
a.jv-sm {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}
.jv-input {
  flex: 1;
  resize: none;
  /* wächst mit dem Text (wo unterstützt), sonst bleibt eine Zeile mit Scrollbalken */
  field-sizing: content;
  min-height: 38px;
  max-height: 160px;
  overflow-y: auto;
  border: 1px solid var(--br-default);
  border-radius: var(--r-s, 6px);
  padding: 8px 10px;
  background: transparent;
  color: var(--tx-primary);
  font: 400 14px/1.4 var(--font-ui);
}
@media (max-width: 640px) {
  .jv-hint {
    display: none;
  }
}
</style>
