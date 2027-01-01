<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { provideHome } from '@/composables/useHome'
import { dayWindow } from '@/lib/startPage'
import { prefs } from '@/lib/prefs'
import TodayScene from '@/features/today/components/TodayScene.vue'
import { COLORS, LANDSCAPES, SKIES, TINTS } from '@/features/today/scene'
import { store } from '@/lib/storage'
import FocusCard from './FocusCard.vue'
import FocusWidgets from './FocusWidgets.vue'
import { CARDS, cards, resetCards } from './cards'
import { playerSrc, youtubeEmbed } from '@/lib/youtube'
import { usePlayer } from './player'
import { clearImage, isImage, loadImage, saveImage } from './backdrop'
import '@/features/today/start.css'
import { PIECES, playFiles, playPiece, type Piece, type Playing } from './music'
import { startRain } from './rain'

// Fokus: Landschaft, Widgets, Wetter und Musik. Nichts Überfälliges, keine roten Zähler.
const { today, nowMin } = provideHome()
const router = useRouter()

const range = computed(() =>
  dayWindow(today.value?.work_start ?? 0, today.value?.work_end ?? 0, prefs.dayStart, prefs.dayEnd),
)
const column = ref<HTMLElement>()
const sceneFailed = ref(false)

// Gemerkt, damit auch das eigene Fenster dieselbe Wahl zeigt.
const swatch = (i: number) => `rgb(${(TINTS[i] ?? [240, 146, 82]).join(' ')})`
const saved = (key: string, options: readonly string[]) => {
  const n = Number(store.get(`kairo-focus-${key}`))
  return options[n] ? n : 0
}
const look = reactive({
  landscape: saved('landscape', LANDSCAPES),
  color: saved('color', COLORS),
  sky: saved('sky', SKIES),
})
watch(look, () =>
  Object.entries(look).forEach(([k, v]) => store.set(`kairo-focus-${k}`, String(v))),
)

// Eigenes Bild statt Landschaft; das Video als Hintergrund liegt darüber.
const image = ref('')
const badImage = ref(false)
const dim = ref(Math.min(70, Math.max(0, Number(store.get('kairo-focus-dim') ?? 25) || 0)))
watch(dim, (v) => store.set('kairo-focus-dim', String(v)))
function showImage(blob: Blob | null) {
  if (image.value) URL.revokeObjectURL(image.value)
  image.value = blob ? URL.createObjectURL(blob) : ''
}
async function pickImage(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  badImage.value = !!file && !isImage(file)
  if (!file || badImage.value) return
  showImage(file)
  await saveImage(file)
}
async function removeImage() {
  showImage(null)
  await clearImage()
}
void loadImage().then(showImage)

// Seitenleiste rechts: kommt am Rand oder per Knopf und geht kurz nach dem Verlassen von selbst.
const open = ref(false)
const side = ref<HTMLElement>()
let away: ReturnType<typeof setTimeout> | undefined
const keepSide = () => clearTimeout(away)
function hideSoon() {
  clearTimeout(away)
  away = setTimeout(() => {
    if (side.value?.querySelector(':focus-visible'))
      hideSoon() // wer mit der Tastatur drin ist
    else open.value = false
  }, 3000)
}
// Nur die Maus schließt von selbst; nach Fingertipp oder Enter bleibt die Leiste, bis man sie zumacht.
function hoverSide(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  open.value = true
  hideSoon()
}
function openSide() {
  keepSide()
  open.value = true
}
function leaveSide(e: PointerEvent) {
  if (e.pointerType === 'mouse') hideSoon()
}

let stopRain: (() => void) | undefined
const rain = ref(false)
function toggleRain() {
  rain.value = !rain.value
  if (rain.value) stopRain = startRain()
  else stopRain?.()
}

// Musik: eingebaute Stücke, eigene Dateien (bis zum Neuladen gemerkt, nichts wird hochgeladen) oder YouTube.
type Choice = Piece | 'files' | 'youtube' | ''
const music = ref<Choice>('')
const track = ref('')
const files = ref<File[]>([])
let playing: Playing | undefined
function play(choice: Choice) {
  playing?.stop()
  playing = undefined
  music.value = choice
  if (choice === 'files') playing = playFiles(files.value, (name) => (track.value = name))
  else if (choice && choice !== 'youtube') playing = playPiece(choice)
}

// Erst beim Abspielen wird YouTube geladen, vorher geht nichts dorthin.
const link = ref(store.get('kairo-focus-youtube') ?? '')
const video = ref('')
const badLink = ref(false)
// Standard: nur der Ton, das Bild bleibt unsichtbar. Wahlweise als Hintergrund oder im eigenen Widget.
type VideoMode = 'audio' | 'bg' | 'card'
const MODES: Record<VideoMode, string> = { audio: 'Nur Ton', bg: 'Hintergrund', card: 'Fenster' }
const savedMode = store.get('kairo-focus-video-mode') as VideoMode | null
const videoMode = ref<VideoMode>(savedMode && savedMode in MODES ? savedMode : 'audio')
const frame = ref<HTMLIFrameElement>()
const player = usePlayer(frame)
// Eine feste Adresse: ändert sie sich oder zieht der iframe um, lädt YouTube neu und hält an.
const videoSrc = computed(() =>
  playerSrc(video.value, { origin: location.origin, background: true }),
)
function playLink() {
  const src = youtubeEmbed(link.value)
  badLink.value = !src
  if (!src) return
  player.reset()
  video.value = src
  cards.video.hidden = false
  store.set('kairo-focus-youtube', link.value)
  play('youtube')
  open.value = false // sonst liegt die Leiste über dem Player
}
// Der Wechsel ändert nur, wie derselbe iframe dargestellt wird; das Video läuft ungestört weiter.
function setVideoMode(mode: VideoMode) {
  if (mode === videoMode.value) return
  videoMode.value = mode
  store.set('kairo-focus-video-mode', mode)
}
const showVideoBg = computed(() => music.value === 'youtube' && videoMode.value === 'bg')
// Im Fenster liegt der iframe über dem Platzhalter der Karte; Lage und Größe werden mitgeführt.
const slot = ref<HTMLElement>()
const slotBox = ref({ x: 0, y: 0, w: 0, h: 0 })
let follow = 0
function followSlot() {
  const el = slot.value
  const page = el?.closest('.focus-page')
  if (el && page) {
    const a = el.getBoundingClientRect()
    const b = page.getBoundingClientRect()
    const box = { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }
    const cur = slotBox.value
    if (box.x !== cur.x || box.y !== cur.y || box.w !== cur.w || box.h !== cur.h)
      slotBox.value = box
  }
  follow = requestAnimationFrame(followSlot)
}
watch(
  () => music.value === 'youtube' && videoMode.value === 'card',
  (on) => {
    cancelAnimationFrame(follow)
    if (on) follow = requestAnimationFrame(followSlot)
  },
  { immediate: true },
)
onBeforeUnmount(() => cancelAnimationFrame(follow))
const videoStyle = computed(() => {
  if (videoMode.value !== 'card') return {}
  const { x, y, w, h } = slotBox.value
  return {
    left: `${x}px`,
    top: `${y}px`,
    width: `${w}px`,
    height: `${h}px`,
    zIndex: cards.video.z,
  }
})
// Leertaste hält das Video an und lässt es weiterlaufen, solange kein Feld oder Knopf den Fokus hat.
function onSpace(e: KeyboardEvent) {
  if (e.key !== ' ' || music.value !== 'youtube' || e.metaKey || e.ctrlKey || e.altKey) return
  const at = e.target as HTMLElement | null
  if (at?.closest('input, textarea, select, button, a, [contenteditable]')) return
  e.preventDefault()
  player.toggle()
}
function pickFiles(e: Event) {
  const input = e.target as HTMLInputElement
  if (!input.files?.length) return
  files.value = [...input.files]
  input.value = ''
  play('files')
}

// Eigenes Fenster für den zweiten Bildschirm; hier geht es dann zurück an die Arbeit.
const popped = window.name === 'kairo-fokus'
function leave() {
  if (popped) window.close()
  else if (history.state?.back) router.back()
  else void router.push('/today')
}
function popOut() {
  if (window.open('/fokus', 'kairo-fokus', 'popup,width=1280,height=720')) leave()
}
const canFullscreen = document.fullscreenEnabled
function fullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

// Der Mauszeiger verschwindet, wenn die Maus ruht.
const awake = ref(true)
let idle: ReturnType<typeof setTimeout> | undefined
function wake() {
  awake.value = true
  clearTimeout(idle)
  idle = setTimeout(() => (awake.value = false), 4000)
}
onMounted(() => {
  wake()
  window.addEventListener('keydown', onSpace)
})
onBeforeUnmount(() => {
  showImage(null)
  window.removeEventListener('keydown', onSpace)
  clearTimeout(idle)
  clearTimeout(away)
  stopRain?.()
  playing?.stop()
  if (document.fullscreenElement) void document.exitFullscreen()
})
</script>

<template>
  <div
    class="focus-page"
    :class="{ awake }"
    :style="{ '--dim': `${dim}%` }"
    @pointermove="wake"
    @pointerdown="wake"
    @click.self="open = false"
    @keydown.esc="open = false"
  >
    <TodayScene
      v-if="column && !sceneFailed && !showVideoBg && !image"
      ambient
      :rain="rain"
      :landscape="look.landscape"
      :color="look.color"
      :sky="look.sky"
      :now-min="nowMin"
      :range="range"
      :column="column"
      clock=""
      remaining=""
      @fail="sceneFailed = true"
    />
    <h1 class="sr-only">{{ $t('Fokus') }}</h1>
    <!-- Daran richtet sich die Landschaft aus; so bleibt sie stehen, wenn die Karte wandert -->
    <div ref="column" class="focus-anchor" aria-hidden="true"></div>
    <div v-if="image && !showVideoBg" class="focus-image-bg">
      <img :src="image" alt="" />
    </div>
    <FocusWidgets />
    <FocusCard
      v-if="music === 'youtube' && videoMode === 'card'"
      id="video"
      title="YouTube"
      @close="play('')"
    >
      <div ref="slot" class="focus-video-slot"></div>
    </FocusCard>
    <!-- Der einzige Player. Nur Ton: unsichtbar (nicht display:none, sonst pausiert der Browser ihn);
         Hintergrund: füllt die Seite, Klicks gehen durch; Fenster: liegt über dem Platzhalter der Karte. -->
    <div
      v-if="music === 'youtube'"
      class="focus-video"
      :class="`focus-video-${videoMode}`"
      :style="videoStyle"
      :aria-hidden="videoMode === 'audio' ? 'true' : undefined"
    >
      <iframe
        ref="frame"
        :src="videoSrc"
        title="YouTube"
        :tabindex="videoMode === 'card' ? undefined : -1"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerpolicy="strict-origin-when-cross-origin"
        @load="player.loaded"
      ></iframe>
    </div>
    <div
      v-if="music === 'youtube'"
      class="focus-player"
      :class="{ paused: player.paused.value }"
      role="group"
      :aria-label="$t('Video-Steuerung')"
    >
      <button
        type="button"
        class="icon-btn"
        :aria-label="player.paused.value ? $t('Fortsetzen') : $t('Anhalten')"
        :data-tip="
          (player.paused.value ? $t('Fortsetzen') : $t('Anhalten')) + ' (' + $t('Leertaste') + ')'
        "
        @click="player.toggle"
      >
        <svg class="ic"><use :href="player.paused.value ? '#i-play' : '#i-pause'" /></svg>
      </button>
      <button
        type="button"
        class="icon-btn"
        :aria-label="player.muted.value ? $t('Ton an') : $t('Ton aus')"
        :data-tip="player.muted.value ? $t('Ton an') : $t('Ton aus')"
        @click="player.toggleMute"
      >
        <svg class="ic"><use :href="player.muted.value ? '#i-mute' : '#i-speaker'" /></svg>
      </button>
      <div class="seg focus-player-mode" role="group" :aria-label="$t('Ansicht')">
        <button
          v-for="(name, m) in MODES"
          :key="m"
          type="button"
          :aria-pressed="videoMode === m"
          @click="setVideoMode(m)"
        >
          {{ $t(name) }}
        </button>
      </div>
      <button
        type="button"
        class="icon-btn"
        :aria-label="$t('Video schließen')"
        :data-tip="$t('Video schließen')"
        @click="play('')"
      >
        <svg class="ic"><use href="#i-x" /></svg>
      </button>
    </div>
    <!-- Rechts ist nur beim Bewegen ein Knopf zu sehen; mit der Maus reicht auch der Rand -->
    <div class="focus-edge" @pointerenter="hoverSide"></div>
    <button
      type="button"
      class="btn btn-secondary focus-open"
      aria-controls="focus-side"
      :aria-expanded="open"
      @click="openSide"
    >
      <svg class="ic"><use href="#i-gear" /></svg>
      {{ $t('Anpassen') }}
    </button>
    <aside
      id="focus-side"
      ref="side"
      class="focus-side"
      :class="{ open }"
      :aria-label="$t('Anpassen')"
      @pointerenter="keepSide"
      @pointerdown="keepSide"
      @pointerleave="leaveSide"
    >
      <div class="focus-head">
        <h2>{{ $t('Anpassen') }}</h2>
        <button type="button" class="icon-btn" :aria-label="$t('Schließen')" @click="open = false">
          <svg class="ic"><use href="#i-x" /></svg>
        </button>
      </div>
      <div class="focus-side-body">
        <section class="focus-group">
          <h3>{{ $t('Widgets') }}</h3>
          <label v-for="(name, id) in CARDS" :key="id" class="focus-switch">
            {{ $t(name) }}
            <input
              type="checkbox"
              role="switch"
              class="st-switch"
              :checked="!cards[id].hidden"
              @change="cards[id].hidden = !cards[id].hidden"
            />
          </label>
          <button type="button" class="btn btn-secondary focus-reset" @click="resetCards">
            {{ $t('Anordnung zurücksetzen') }}
          </button>
        </section>
        <section class="focus-group">
          <h3>{{ $t('Szene') }}</h3>
          <span class="lbl">{{ $t('Landschaft') }}</span>
          <div class="seg" role="group" :aria-label="$t('Landschaft')">
            <button
              v-for="(name, i) in LANDSCAPES"
              :key="name"
              type="button"
              :aria-pressed="look.landscape === i"
              @click="look.landscape = i"
            >
              {{ $t(name) }}
            </button>
          </div>

          <span class="lbl">{{ $t('Farbe') }}</span>
          <div class="focus-swatches" role="group" :aria-label="$t('Farbe')">
            <button
              v-for="(name, i) in COLORS"
              :key="name"
              type="button"
              class="focus-swatch"
              :style="{ '--sw': swatch(i) }"
              :aria-pressed="look.color === i"
              :aria-label="$t(name)"
              :data-tip="$t(name)"
              @click="look.color = i"
            ></button>
          </div>

          <span class="lbl">{{ $t('Himmel') }}</span>
          <div class="seg" role="group" :aria-label="$t('Himmel')">
            <button
              v-for="(name, i) in SKIES"
              :key="name"
              type="button"
              :aria-pressed="look.sky === i"
              @click="look.sky = i"
            >
              {{ $t(name) }}
            </button>
          </div>

          <span class="lbl">{{ $t('Eigenes Bild') }}</span>
          <div class="focus-acts">
            <label class="btn btn-secondary focus-file">
              {{ image ? $t('Bild ändern') : $t('Bild wählen') }}
              <input type="file" class="sr-only" accept="image/*" @change="pickImage" />
            </label>
            <button v-if="image" type="button" class="btn btn-ghost" @click="removeImage">
              {{ $t('Entfernen') }}
            </button>
          </div>
          <p v-if="badImage" class="focus-track" role="alert">
            {{ $t('Das ist kein Bild oder es ist zu groß (höchstens 30 MB).') }}
          </p>
          <label v-if="image || showVideoBg" class="focus-dim">
            <span class="lbl">{{ $t('Abdunkeln') }}</span>
            <input v-model.number="dim" type="range" min="0" max="70" step="5" />
          </label>

          <label class="focus-switch">
            {{ $t('Regen') }}
            <input
              type="checkbox"
              role="switch"
              class="st-switch"
              :checked="rain"
              @change="toggleRain"
            />
          </label>
        </section>
        <section class="focus-group">
          <h3>{{ $t('Musik') }}</h3>
          <div class="seg" role="group" :aria-label="$t('Musik')">
            <button type="button" :aria-pressed="music === ''" @click="play('')">
              {{ $t('Aus') }}
            </button>
            <button
              v-for="(name, key) in PIECES"
              :key="key"
              type="button"
              :aria-pressed="music === key"
              @click="play(key)"
            >
              {{ $t(name) }}
            </button>
            <button
              v-if="files.length"
              type="button"
              :aria-pressed="music === 'files'"
              @click="play('files')"
            >
              {{ $t('Eigene') }}
            </button>
          </div>
          <p v-if="music === 'files'" class="focus-track">{{ track }}</p>
          <div class="focus-acts">
            <label class="btn btn-secondary focus-file">
              {{ $t('Eigene Musik') }}
              <input type="file" class="sr-only" accept="audio/*" multiple @change="pickFiles" />
            </label>
            <button
              v-if="music === 'files' && files.length > 1"
              type="button"
              class="btn btn-secondary"
              @click="playing?.next?.()"
            >
              {{ $t('Weiter') }}
            </button>
          </div>

          <form class="focus-link" @submit.prevent="playLink">
            <input
              v-model="link"
              class="input"
              :placeholder="$t('YouTube-Link')"
              :aria-label="$t('YouTube-Link')"
              :aria-invalid="badLink"
              @input="badLink = false"
            />
            <button type="submit" class="btn btn-secondary">{{ $t('Abspielen') }}</button>
          </form>
          <p v-if="badLink" class="focus-track" role="alert">
            {{ $t('Das ist kein YouTube-Link.') }}
          </p>
        </section>
        <section class="focus-group">
          <h3>{{ $t('Ansicht') }}</h3>
          <div class="focus-acts">
            <button v-if="!popped" type="button" class="btn btn-secondary" @click="popOut">
              {{ $t('Eigenes Fenster') }}
            </button>
            <button
              v-if="canFullscreen"
              type="button"
              class="btn btn-secondary"
              @click="fullscreen"
            >
              {{ $t('Vollbild') }}
            </button>
            <button v-if="popped" type="button" class="btn btn-ghost" @click="leave">
              {{ $t('Raus') }}
            </button>
          </div>
        </section>
      </div>
    </aside>
  </div>
</template>

<style scoped>
/* Knöpfe, Felder und Farben kommen aus Kairo; die Fokus-Seite folgt Theme und Palette. */
.focus-page {
  position: relative;
  height: 100%;
  overflow: clip; /* hidden ließe die geparkte Seitenleiste die Seite verschieben */
  background-color: var(--bg-0);
  color: var(--tx-primary);
}
.focus-anchor {
  position: absolute;
  top: 0;
  left: 24px;
  /* Sonne und Mond laufen rechts davon, also rechts an den oberen Karten vorbei. */
  width: min(560px, 100% - 48px);
  visibility: hidden;
}
.focus-video-slot {
  width: 100%;
  height: 100%;
}
.focus-video {
  position: absolute;
  overflow: hidden;
}
.focus-video iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.focus-video-audio {
  z-index: -1;
  top: 0;
  left: 0;
  width: 200px;
  height: 200px; /* YouTube verlangt mindestens 200 × 200 */
  opacity: 0;
  pointer-events: none;
}
.focus-video-bg {
  z-index: 0;
  inset: 0;
  container-type: size;
  background: var(--bg-0);
  pointer-events: none; /* Widgets und Seite bleiben bedienbar */
}
/* Wie background-size: cover für 16:9, etwas größer, damit Titel und Zeichen am Rand wegfallen */
.focus-video-bg iframe {
  position: absolute;
  top: 50%;
  left: 50%;
  width: max(100cqw, calc(100cqh * 16 / 9));
  height: max(100cqh, calc(100cqw * 9 / 16));
  transform: translate(-50%, -50%) scale(1.2);
}
/* Leicht abgedunkelt, damit die Widgets lesbar bleiben */
.focus-video-bg::after {
  content: '';
  position: absolute;
  inset: 0;
  background: color-mix(in oklab, var(--bg-0) var(--dim, 22%), transparent);
}
/* Die Ecke zum Größenziehen der Karte bleibt frei */
.focus-video-card {
  clip-path: polygon(
    0 0,
    100% 0,
    100% calc(100% - 24px),
    calc(100% - 24px) calc(100% - 24px),
    calc(100% - 24px) 100%,
    0 100%
  );
}
.focus-image-bg {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--bg-0);
  pointer-events: none;
}
.focus-image-bg img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.focus-image-bg::after {
  content: '';
  position: absolute;
  inset: 0;
  background: color-mix(in oklab, var(--bg-0) var(--dim, 25%), transparent);
}
.focus-dim {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.focus-dim input {
  width: 100%;
  accent-color: var(--a-focus);
}
.focus-player {
  position: absolute;
  z-index: 500;
  right: 24px;
  bottom: 24px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-pill);
  background: color-mix(in oklab, var(--bg-1) 88%, transparent);
  backdrop-filter: blur(16px);
  transition: opacity var(--dur-fold) var(--ease-fold);
}
.focus-player .icon-btn {
  border-radius: 50%;
}
.focus-player-mode {
  border-radius: var(--r-pill);
}
/* Am Handy liegen unten die Widgets: dort oben links, neben „Anpassen“. */
@media (max-width: 760px) {
  .focus-player {
    top: 24px;
    right: auto;
    bottom: auto;
    left: 16px;
  }
}
/* Ruht die Maus, verschwindet sie mit dem Zeiger; angehalten bleibt sie da. */
@media (hover: hover) {
  .focus-page:not(.awake) .focus-player:not(.paused, :focus-within) {
    opacity: 0;
    pointer-events: none;
  }
}
.focus-link {
  display: flex;
  gap: 8px;
}
.focus-link .input {
  flex: 1;
  min-width: 0;
}
.focus-page:not(.awake) {
  cursor: none;
}
.focus-edge {
  position: absolute;
  z-index: 1; /* unter den Widgets */
  top: 0;
  right: 0;
  bottom: 0;
  width: 24px;
}
.focus-open {
  position: absolute;
  z-index: 500;
  top: 24px;
  right: 24px;
  transition: opacity var(--dur-fold) var(--ease-fold);
}
/* Nur mit Maus: am Touchgerät gäbe es nichts, was den Knopf wieder weckt, und der erste Fingertipp ginge ins Leere. */
@media (hover: hover) {
  .focus-page:not(.awake) .focus-open:not(:focus-visible) {
    opacity: 0;
    pointer-events: none;
  }
}
.focus-side {
  position: absolute;
  z-index: 501;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: min(320px, 100%);
  border-left: 1px solid var(--br-subtle);
  background: var(--bg-1);
  cursor: auto;
  visibility: hidden;
  transform: translateX(105%);
  transition:
    transform var(--dur-fold) var(--ease-fold),
    visibility 0s linear var(--dur-fold);
}
.focus-side.open {
  visibility: visible;
  transform: none;
  transition: transform var(--dur-fold) var(--ease-fold);
}
.focus-head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--br-subtle);
}
.focus-head h2 {
  margin: 0;
  font: 500 var(--fs-m) / 1 var(--font-ui);
}
.focus-side-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
}
.focus-group {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 8px;
  padding: 0 12px 12px;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-m);
}
.focus-group h3 {
  margin: 0 -12px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--br-subtle);
  color: var(--tx-muted);
  font: 500 var(--fs-s) / 1.4 var(--font-ui);
}
.focus-group .lbl {
  margin: 4px 0 0;
}
.focus-side .seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.focus-side .seg button {
  justify-content: center;
}
.focus-swatches {
  display: flex;
  gap: 12px;
  padding: 4px;
}
.focus-swatch {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--sw);
  box-shadow: 0 0 0 1px var(--br-default);
}
.focus-swatch[aria-pressed='true'] {
  box-shadow:
    0 0 0 2px var(--bg-0),
    0 0 0 4px var(--sw);
}
.focus-track {
  margin: 0;
  color: var(--tx-muted);
  font-size: var(--fs-s);
  overflow-wrap: anywhere;
}
.focus-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  cursor: pointer;
}
.focus-reset {
  justify-content: center;
}
.focus-acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.focus-file {
  cursor: pointer;
}
.focus-file:focus-within {
  border-color: var(--a-focus);
  box-shadow: 0 0 0 2px var(--ring);
}
</style>
