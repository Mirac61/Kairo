<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { cards, home, toFront, type Box, type CardId, type Room } from './cards'

// Widget auf der Fokus-Seite: anfassen und verschieben (rastet ein), an der Ecke größer oder
// kleiner ziehen, zentrieren, schließen. Verschieben und Größe gehen auch mit den Pfeiltasten.
const props = defineProps<{ id: CardId; title: string; count?: number }>()
const emit = defineEmits<{ close: [] }>()
const card = cards[props.id]

const EDGE = 8
// YouTube verlangt einen sichtbaren Player.
const MIN = { w: 220, h: props.id === 'video' ? 240 : 150 }
const el = ref<HTMLElement>()
const room = ref<Room>({ w: 0, h: 0 })
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))
// Gemerkt wird, was gezogen wurde; angezeigt wird es in das Fenster eingepasst.
function fit(want: Box): Box {
  const { w: W, h: H } = room.value
  const w = clamp(want.w, MIN.w, W - 2 * EDGE)
  const h = clamp(want.h, MIN.h, H - 2 * EDGE)
  const x = clamp(want.x, EDGE, W - w - EDGE)
  // Oben rechts sitzt „Anpassen“, dort rutscht das Widget darunter.
  const top = x + w > W - 160 ? 64 : EDGE
  return { x, w, h, y: clamp(want.y, top, H - h - EDGE) }
}
const box = computed(() => fit(card.box ?? home(props.id, room.value)))
const style = computed(() => ({
  left: `${box.value.x}px`,
  top: `${box.value.y}px`,
  width: `${box.value.w}px`,
  height: `${box.value.h}px`,
  zIndex: card.z,
}))

function measure() {
  const page = el.value?.parentElement
  if (page) room.value = { w: page.clientWidth, h: page.clientHeight }
}
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(measure)
  watcher.observe(el.value!.parentElement!)
  measure()
})
onBeforeUnmount(() => watcher?.disconnect())

const moved = (from: Box, dx: number, dy: number) =>
  fit({ ...from, x: from.x + dx, y: from.y + dy })
// Beim Ziehen an der Ecke bleibt oben links stehen.
const sized = (from: Box, dw: number, dh: number) => ({
  ...from,
  w: clamp(from.w + dw, MIN.w, room.value.w - from.x - EDGE),
  h: clamp(from.h + dh, MIN.h, room.value.h - from.y - EDGE),
})

// Einrasten beim Ziehen: Seitenmitte, Ränder, bündig oder mit Abstand an den anderen Widgets.
const SNAP = 10
const GAP = 16
const guide = ref<{ x?: number; y?: number }>({})
// Jede Marke: wo die vordere Kante landet und wo dafür die Hilfslinie steht.
function snap(at: number, size: number, total: number, others: [number, number][]) {
  const marks: [number, number][] = [
    [(total - size) / 2, total / 2],
    [GAP, GAP],
    [total - GAP - size, total - GAP],
    ...others.flatMap(([a, len]): [number, number][] => [
      [a, a],
      [a + len - size, a + len],
      [a + len + GAP, a + len + GAP],
      [a - GAP - size, a - GAP],
    ]),
  ]
  const [pos, line] = marks.find(([p]) => Math.abs(p - at) <= SNAP) ?? [Math.round(at / 8) * 8]
  return { pos, line }
}
function snapped(to: Box): Box {
  const others = [...el.value!.parentElement!.querySelectorAll<HTMLElement>('.focus-card')].filter(
    (c) => c !== el.value && c.offsetParent,
  )
  const x = snap(
    to.x,
    to.w,
    room.value.w,
    others.map((c) => [c.offsetLeft, c.offsetWidth]),
  )
  const y = snap(
    to.y,
    to.h,
    room.value.h,
    others.map((c) => [c.offsetTop, c.offsetHeight]),
  )
  const box = fit({ ...to, x: x.pos, y: y.pos })
  // Schiebt das Fenster das Widget zurück, stimmt die Linie nicht mehr.
  guide.value = {
    x: box.x === x.pos ? x.line : undefined,
    y: box.y === y.pos ? y.line : undefined,
  }
  return box
}
function center() {
  const { w, h } = box.value
  card.box = fit({ w, h, x: (room.value.w - w) / 2, y: (room.value.h - h) / 2 })
  toFront(props.id)
}

let grab: { x: number; y: number; box: Box; size: boolean } | undefined
function down(e: PointerEvent) {
  toFront(props.id)
  if (e.button !== 0) return
  const hit = e.target as HTMLElement
  const size = !!hit.closest('.focus-card-size')
  if (!size) {
    if (hit.closest('button:not(.focus-card-grip), input, label, a')) return
    if (e.pointerType !== 'mouse' && !hit.closest('header')) return // am Finger scrollt der Inhalt
    if (hit.scrollHeight > hit.clientHeight && e.offsetX >= hit.clientWidth) return // Rollbalken
  }
  el.value!.setPointerCapture(e.pointerId)
  grab = { x: e.clientX, y: e.clientY, box: box.value, size }
}
function drag(e: PointerEvent) {
  if (!grab) return
  const [dx, dy] = [e.clientX - grab.x, e.clientY - grab.y]
  if (!dx && !dy) return
  const { box: from, size } = grab
  card.box = size ? sized(from, dx, dy) : snapped({ ...from, x: from.x + dx, y: from.y + dy })
}
function drop() {
  grab = undefined
  guide.value = {}
}
const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
}
function keys(e: KeyboardEvent, change: typeof moved) {
  const step = STEPS[e.key]
  if (!step) return
  e.preventDefault()
  card.box = change(box.value, ...step)
}
function close() {
  card.hidden = true
  emit('close')
}
</script>

<template>
  <section
    v-show="!card.hidden"
    ref="el"
    class="focus-card"
    :class="`focus-card-${id}`"
    :style="style"
    :aria-label="title"
    @pointerdown="down"
    @pointermove="drag"
    @pointerup="drop"
    @pointercancel="drop"
  >
    <header>
      <button
        type="button"
        class="focus-card-grip"
        :aria-label="$t('{title} verschieben', { title })"
        @keydown="keys($event, moved)"
      >
        {{ title }}
        <span v-if="count" class="start-count">{{ count }}</span>
      </button>
      <button
        type="button"
        class="icon-btn focus-card-tool"
        :aria-label="$t('{title} zentrieren', { title })"
        :data-tip="$t('In die Mitte')"
        @click="center"
      >
        <svg class="ic"><use href="#i-today" /></svg>
      </button>
      <button
        type="button"
        class="icon-btn focus-card-tool"
        :aria-label="$t('{title} schließen', { title })"
        @click="close"
      >
        <svg class="ic"><use href="#i-x" /></svg>
      </button>
    </header>
    <div class="focus-card-body start"><slot /></div>
    <button
      type="button"
      class="focus-card-size"
      :aria-label="$t('{title} Größe ändern', { title })"
      @keydown="keys($event, sized)"
    ></button>
  </section>
  <i
    v-if="guide.x !== undefined"
    class="focus-guide focus-guide-x"
    :style="{ left: `${guide.x}px` }"
  ></i>
  <i
    v-if="guide.y !== undefined"
    class="focus-guide focus-guide-y"
    :style="{ top: `${guide.y}px` }"
  ></i>
</template>

<style scoped>
/* Wie die Gruppen in den Einstellungen: feiner Rand, Kopfzeile mit Trennlinie, kein Schatten. */
.focus-card {
  position: absolute;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-m);
  background: color-mix(in oklab, var(--bg-1) 92%, transparent);
  backdrop-filter: blur(16px);
  cursor: grab;
  user-select: none;
}
.focus-card:active {
  cursor: grabbing;
}
header {
  display: flex;
  flex: none;
  align-items: center;
  padding-right: 6px;
  border-bottom: 1px solid var(--br-subtle);
  touch-action: none;
}
.focus-card-grip {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  padding: 10px 16px;
  text-align: left;
  color: var(--tx-muted);
  font: 500 var(--fs-s) / 1.4 var(--font-ui);
  cursor: inherit;
}
.focus-card-body.start {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
  container-type: size;
}
.focus-card-size {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 24px;
  height: 24px;
  border: 0;
  padding: 0;
  background: none;
  cursor: nwse-resize;
  touch-action: none;
}
.focus-card-size::after {
  content: '';
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 8px;
  height: 8px;
  border-right: 2px solid var(--tx-muted);
  border-bottom: 2px solid var(--tx-muted);
}
.focus-card-size:focus-visible {
  outline: 2px solid var(--a-focus);
  outline-offset: -2px;
}

/* Die Uhr liegt ohne Kasten in der Landschaft. */
.focus-card-clock {
  border-color: transparent;
  background: none;
  backdrop-filter: none;
}
.focus-card-clock header {
  border-color: transparent;
}
.focus-card-clock .focus-card-body {
  overflow: hidden;
}
.focus-card-clock .focus-card-grip,
.focus-card-clock .focus-card-tool,
.focus-card-clock .focus-card-size::after {
  color: var(--tx-primary);
  border-color: var(--tx-primary);
}
.focus-card-clock .focus-card-tool {
  border-color: transparent;
}
@media (hover: hover) {
  .focus-card-clock .focus-card-grip {
    opacity: 0;
  }
  .focus-card-clock:hover,
  .focus-card-clock:focus-within {
    border-color: var(--br-default);
  }
  .focus-card-clock:hover .focus-card-grip,
  .focus-card-clock:focus-within .focus-card-grip {
    opacity: 1;
  }
}

/* Ruhig, bis man hinschaut; am Touchgerät immer da. */
@media (hover: hover) {
  .focus-card-tool,
  .focus-card-size::after {
    opacity: 0;
    transition: opacity var(--dur) var(--ease);
  }
  .focus-card:hover .focus-card-tool,
  .focus-card:hover .focus-card-size::after,
  .focus-card:focus-within .focus-card-tool,
  .focus-card:focus-within .focus-card-size::after {
    opacity: 1;
  }
}
.focus-guide {
  position: absolute;
  z-index: 450; /* über den Widgets, unter „Anpassen“ */
  background: var(--a-focus);
  pointer-events: none;
}
.focus-guide-x {
  top: 0;
  bottom: 0;
  width: 1px;
}
.focus-guide-y {
  left: 0;
  right: 0;
  height: 1px;
}
</style>
