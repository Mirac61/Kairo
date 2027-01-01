<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { sunState, type DayWindow } from '@/lib/startPage'
import { prefs } from '@/lib/prefs'
import { createScene } from '../scene'

const props = defineProps<{
  nowMin: number
  range: DayWindow
  column: HTMLElement
  clock: string
  remaining: string
  ambient?: boolean // Fokus: läuft auch ohne Fokus weiter (zweiter Bildschirm)
  rain?: boolean
  landscape?: number
  color?: number
  sky?: number
}>()
const emit = defineEmits<{ (e: 'fail'): void }>()

// Die Schleier ziehen langsam, dafür reichen 10 Bilder pro Sekunde. Ohne Fokus (Kairo neben dem Editor)
// und bei „Bewegung reduzieren“ steht das Bild und wird nur bei Änderungen neu gezeichnet.
const FRAME_MS = 100

const host = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const height = ref(0)
const caption = ref({ left: 0, top: 0 })
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)')

let scene: ReturnType<typeof createScene> = null
let base = [0, 0, 0]
let timer: ReturnType<typeof setInterval> | undefined
let frame = 0
let seconds = 0
const cleanups: (() => void)[] = []

// Hintergrundfarbe der Seite, egal in welcher Schreibweise sie in den Tokens steht.
function readBase(from: HTMLElement) {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!probe) return base
  let color = ''
  for (let el: HTMLElement | null = from; el; el = el.parentElement) {
    color = getComputedStyle(el).backgroundColor
    if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') break
  }
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  return Array.from(probe.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => v / 255)
}

function draw() {
  const el = canvas.value
  const scroller = host.value?.closest('main')
  if (!scene || !el || !scroller || !el.clientWidth) return
  height.value = scroller.clientHeight
  el.style.height = `${height.value}px`
  const box = el.getBoundingClientRect()
  const column = props.column.getBoundingClientRect()
  const padding = parseFloat(getComputedStyle(props.column).paddingRight)
  const { p, night } = sunState(props.nowMin, props.range)
  const sun = scene.draw({
    rain: props.rain && !calm(),
    live: props.ambient,
    // Die Fokus-Seite folgt dem hellen Design, die Startseite bleibt wie sie ist.
    day: props.ambient && document.documentElement.dataset.theme === 'light',
    kind: props.landscape,
    color: props.color,
    orb: props.sky,
    width: box.width,
    height: height.value,
    textLeft: column.left - box.left + padding,
    textRight: column.right - box.left - padding,
    progress: p,
    night,
    base,
    seconds,
  })
  caption.value = { left: Math.min(box.width - 74, sun.x), top: sun.y + 32 }
}

function redraw() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(draw)
}

const calm = () => calmQuery.matches || prefs.motion

function setMotion() {
  clearInterval(timer)
  timer = undefined
  if (calm() || document.hidden || !(props.ambient || document.hasFocus())) return
  // Wellen (Meer) und Regen brauchen flüssigere Bilder als die Startseite.
  const ms = props.landscape === 2 ? 16 : props.rain ? 33 : props.ambient ? 50 : FRAME_MS
  let last = performance.now()
  timer = setInterval(() => {
    const now = performance.now()
    seconds += Math.min(now - last, 200) / 1000 // nach einer Pause geht es dort weiter, wo das Bild stand
    last = now
    redraw()
  }, ms)
}

function listen(target: EventTarget, type: string, handler: () => void) {
  target.addEventListener(type, handler)
  cleanups.push(() => target.removeEventListener(type, handler))
}

onMounted(() => {
  const el = canvas.value!
  scene = createScene(el)
  if (!scene) return emit('fail')
  base = readBase(host.value!)
  listen(el, 'webglcontextlost', () => emit('fail'))
  listen(window, 'focus', setMotion)
  listen(window, 'blur', setMotion)
  listen(document, 'visibilitychange', setMotion)
  listen(calmQuery, 'change', setMotion)

  const resize = new ResizeObserver(redraw)
  resize.observe(el)
  resize.observe(props.column)
  resize.observe(host.value!.closest('main')!)
  // Theme oder Palette gewechselt: Grundfarbe neu lesen.
  const theme = new MutationObserver(() => {
    base = readBase(host.value!)
    redraw()
  })
  theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-palette'] })
  cleanups.push(
    () => resize.disconnect(),
    () => theme.disconnect(),
  )
  setMotion()
  redraw()
})

onBeforeUnmount(() => {
  clearInterval(timer)
  cancelAnimationFrame(frame)
  cleanups.forEach((stop) => stop())
})

watch(() => [props.nowMin, props.range.start, props.range.end, props.color, props.sky], redraw)
watch(
  () => [prefs.motion, props.rain, props.landscape],
  () => {
    setMotion()
    redraw()
  },
)
</script>

<template>
  <div ref="host" class="scene">
    <canvas ref="canvas" aria-hidden="true"></canvas>
    <p
      v-if="clock"
      class="scene-cap"
      :style="{ left: `${caption.left}px`, top: `${caption.top}px` }"
    >
      <b>{{ clock }}</b>
      <span>{{ remaining }}</span>
    </p>
  </div>
</template>

<style scoped>
/* Steht beim Scrollen still: klebt oben, nimmt keinen Platz, die Fläche hängt darunter. */
.scene {
  position: sticky;
  top: 0;
  height: 0;
  z-index: 0;
  pointer-events: none;
}
canvas {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
}
.scene-cap {
  position: absolute;
  margin: 0;
  transform: translateX(-50%);
  text-align: center;
  white-space: nowrap;
  text-shadow:
    0 1px 10px var(--bg-0),
    0 0 3px var(--bg-0);
}
.scene-cap b {
  display: block;
  font: 600 var(--fs-l) / 1.4 var(--font-ui);
  color: var(--tx-primary);
}
.scene-cap span {
  display: block;
  font: 400 var(--fs-s) / 1.4 var(--font-ui);
  color: var(--tx-primary); /* liegt im Schein der Sonne, gedämpft reicht der Kontrast nicht */
}
</style>
