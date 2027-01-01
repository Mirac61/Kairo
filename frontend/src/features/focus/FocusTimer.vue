<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { store } from '@/lib/storage'

// Countdown zum Lernen mit Pause, unabhängig von der Zeiterfassung. Gemerkt wird der Endzeitpunkt,
// so läuft er nach Neuladen und im eigenen Fenster weiter; gerechnet wird gegen die Uhr.
type Phase = 'work' | 'break'
const KEY = 'kairo-focus-timer'
const PHASES = {
  work: { name: 'Lernen', key: `${KEY}-minutes`, start: 25 },
  break: { name: 'Pause', key: `${KEY}-break`, start: 5 },
} as const
const MAX = 12 * 60 // Minuten
const saved = (p: Phase) => {
  const n = Number(store.get(PHASES[p].key))
  return Number.isInteger(n) && n >= 1 && n <= MAX ? n : PHASES[p].start
}
const lengths = reactive({ work: saved('work'), break: saved('break') })
const phase = ref<Phase>(store.get(`${KEY}-phase`) === 'break' ? 'break' : 'work')
const full = computed(() => lengths[phase.value] * 60)
const left = ref(full.value)
const end = ref(0)
const over = ref(false)
const now = ref(Date.now())
const secs = computed(() =>
  end.value ? Math.max(0, Math.ceil((end.value - now.value) / 1000)) : left.value,
)
const two = (n: number) => String(n).padStart(2, '0')
const time = computed(() => {
  const [h, m, s] = [secs.value / 3600, (secs.value / 60) % 60, secs.value % 60].map(Math.floor)
  return h ? `${h}:${two(m!)}:${two(s!)}` : `${two(m!)}:${two(s!)}`
})
// Ganz am Anfang stehen Stunden und Minuten als Felder da, sonst läuft die Zeit herunter.
const idle = computed(() => !end.value && left.value === full.value)
const fields = computed(() => [
  { name: 'Stunden', unit: 'Std', value: two(Math.floor(lengths[phase.value] / 60)) },
  { name: 'Minuten', unit: 'Min', value: two(lengths[phase.value] % 60) },
])
const passed = computed(() => Math.min(100, Math.max(0, (1 - secs.value / full.value) * 100)))

let ctx: AudioContext | undefined
function silence() {
  void ctx?.close()
  ctx = undefined
}
// Drei Töne auf der Audio-Uhr vorgemerkt: die läuft auch, wenn der Browser Timer im Hintergrund bremst.
// shortcut: nur solange die Seite offen ist; nach Neuladen ohne Klick kann der Browser den Ton blocken.
function chime(after: number) {
  silence()
  ctx = new AudioContext()
  for (const [i, frequency] of [660, 880, 1320].entries()) {
    const at = ctx.currentTime + after + i * 0.35
    const gain = new GainNode(ctx, { gain: 0 })
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.2, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.2)
    const osc = new OscillatorNode(ctx, { frequency })
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 1.2)
  }
}

function run(until: number) {
  now.value = Date.now()
  end.value = until
  over.value = false
  store.set(KEY, String(until))
  chime((until - now.value) / 1000)
}
function halt(rest: number) {
  end.value = 0
  left.value = rest
  store.set(KEY, '')
}
function toggle() {
  if (end.value) {
    now.value = Date.now() // der letzte Takt kann alt sein, im Hintergrund sogar sehr
    const rest = secs.value
    silence()
    halt(rest)
  } else run(Date.now() + left.value * 1000)
}
// Andere Phase oder neue Länge: der Timer steht wieder am Anfang.
function choose(p: Phase) {
  silence()
  phase.value = p
  store.set(`${KEY}-phase`, p)
  over.value = false
  halt(full.value)
}
// Beide Felder zusammen zählen: 90 Minuten werden zu 1:30.
const inputs = (el: EventTarget | null) =>
  (el as HTMLElement).closest('.focus-timer-set')!.querySelectorAll('input')
function show(el: EventTarget | null) {
  inputs(el).forEach((input, i) => (input.value = fields.value[i]!.value))
}
function typed(e: Event) {
  const [h, m] = [...inputs(e.target)].map((input) => Number(input.value))
  const total = Math.round(h! * 60 + m!)
  // Null ist ein Zwischenstand (erst Stunden auf 0, dann Minuten tippen): noch nicht zurücksetzen.
  if (!(total >= 1)) return
  const { key } = PHASES[phase.value]
  lengths[phase.value] = Math.min(total, MAX)
  store.set(key, String(lengths[phase.value]))
  choose(phase.value)
  show(e.target)
}
// Wer die Felder verlässt, sieht wieder, was wirklich gilt.
function leaveFields(e: FocusEvent) {
  const set = e.currentTarget as HTMLElement
  if (!set.contains(e.relatedTarget as Node | null)) show(e.target)
}
const selectAll = (e: Event) => (e.target as HTMLInputElement).select()

const tick = setInterval(() => {
  now.value = Date.now()
  if (end.value && now.value >= end.value) {
    // Der Klang läuft noch: erst danach schließen. Weiter geht es mit einem Klick auf „Los“.
    const ringing = ctx
    ctx = undefined
    setTimeout(() => void ringing?.close(), 2500)
    choose(phase.value === 'work' ? 'break' : 'work')
    over.value = true
  }
}, 250)
// Ohne Klick (neu geladen, eigenes Fenster) bleibt der Ton gesperrt: beim nächsten Tipp neu vormerken.
function unmute() {
  if (end.value && ctx?.state === 'suspended') chime((end.value - Date.now()) / 1000)
}
onMounted(() => {
  window.addEventListener('pointerdown', unmute)
  const until = Number(store.get(KEY))
  if (until > Date.now()) run(until)
})
onBeforeUnmount(() => {
  clearInterval(tick)
  window.removeEventListener('pointerdown', unmute)
  silence()
})
</script>

<template>
  <div class="focus-timer">
    <div class="seg focus-timer-phase" role="group" :aria-label="$t('Timer')">
      <button
        v-for="(p, id) in PHASES"
        :key="id"
        type="button"
        :aria-pressed="phase === id"
        :disabled="!!end"
        @click="choose(id)"
      >
        {{ $t(p.name) }}
      </button>
    </div>
    <div v-if="idle" class="focus-timer-time focus-timer-set" @focusout="leaveFields">
      <template v-for="(f, i) in fields" :key="f.name">
        <!-- Der Platzhalter hält den Doppelpunkt auf Höhe der Ziffern -->
        <span v-if="i" aria-hidden="true">:<small>&nbsp;</small></span>
        <label>
          <input
            type="text"
            inputmode="numeric"
            maxlength="3"
            :value="f.value"
            :aria-label="$t(f.name)"
            @focus="selectAll"
            @change="typed"
          />
          <small>{{ $t(f.unit) }}</small>
        </label>
      </template>
    </div>
    <span v-else class="focus-timer-time" :class="{ long: time.length > 5 }" role="timer">
      {{ time }}
    </span>
    <div v-if="!idle" class="st-prog" aria-hidden="true">
      <i :style="{ width: passed + '%' }"></i>
    </div>
    <p v-if="over" class="focus-timer-over" role="status">{{ $t('Zeit ist um') }}</p>
    <div class="focus-timer-acts">
      <button
        type="button"
        class="btn"
        :class="end ? 'btn-secondary' : 'btn-primary'"
        @click="toggle"
      >
        {{ end ? $t('Anhalten') : $t('Los') }}
      </button>
      <button v-if="!end && !idle" type="button" class="btn btn-ghost" @click="choose(phase)">
        {{ $t('Zurücksetzen') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Rangfolge: die Zeit ist groß, darunter ein Knopf, die Phase bleibt klein oben. */
.focus-timer {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;
  overflow: hidden;
  padding: 8px 16px 16px;
  text-align: center;
}
.focus-timer .focus-timer-phase {
  flex: none;
}
.focus-timer-phase button {
  min-height: 28px;
  padding-block: 4px;
  color: var(--tx-muted);
  font-size: var(--fs-s);
}
.focus-timer-time {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  color: var(--tx-primary);
  font: 500 clamp(var(--fs-2xl), min(24cqi, 34cqh), calc(var(--fs-hero) * 4)) / 1 var(--font-ui);
  font-variant-numeric: tabular-nums;
}
/* Mit Stunden sind es bis zu acht Zeichen. */
.focus-timer-time.long {
  font-size: clamp(var(--fs-2xl), min(16cqi, 34cqh), calc(var(--fs-hero) * 3));
}
.focus-timer-set {
  align-items: center;
  gap: 0.05em;
}
.focus-timer-set > span {
  color: var(--tx-muted);
}
.focus-timer-set > span,
.focus-timer-set label {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.focus-timer-set input {
  width: 2.3ch;
  border: 0;
  border-radius: var(--r-s);
  padding: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: center;
  cursor: text;
}
.focus-timer-set input:hover {
  background: var(--bg-hover);
}
.focus-timer-set input:focus-visible {
  outline: none;
  background: var(--bg-2);
  box-shadow: 0 0 0 2px var(--ring);
}
.focus-timer-set small {
  color: var(--tx-muted);
  font: 400 var(--fs-xs) / 1.4 var(--font-ui);
}
.focus-timer .st-prog {
  flex: none;
  align-self: stretch;
  margin-bottom: 12px;
}
.focus-timer-over {
  margin: 0 0 8px;
  color: var(--tx-secondary);
  font-size: var(--fs-s);
}
.focus-timer-acts {
  display: flex;
  align-self: stretch;
  gap: 8px;
}
.focus-timer-acts .btn-primary,
.focus-timer-acts .btn-secondary {
  flex: 1;
  justify-content: center;
}
/* Wird das Widget niedrig, geht erst das Beiwerk, Zeit und Knopf bleiben. */
@container (max-height: 185px) {
  .focus-timer {
    padding-block: 4px 8px;
  }
  .focus-timer .st-prog,
  .focus-timer-set small,
  .focus-timer-over {
    display: none;
  }
}
@container (max-height: 135px) {
  .focus-timer .focus-timer-phase {
    display: none;
  }
}
</style>
