<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Jarvis im Gespräch: Kugel mit Farbwolken, umgeben von drei weichen Wellen im Akzentton.
// Beim Zuhören fließen die Wellen nach innen, beim Sprechen nach außen; level() ist der Pegel 0..1
// von Mikrofon bzw. Wiedergabe. Rein dekorativ, der Zustand steht als Text daneben.
const props = defineProps<{ state: 'listen' | 'think' | 'speak'; level: () => number }>()

// Pro Zustand: Grundenergie, Anteil des Pegels, Atemtiefe, Tempo der Wolken (rad/ms), Fließrichtung.
const MOOD = {
  listen: { floor: 0.3, voice: 0.22, breath: 0.06, speed: 0.0006, flow: -1 },
  think: { floor: 0.22, voice: 0, breath: 0.04, speed: 0.0004, flow: 0 },
  speak: { floor: 0.4, voice: 0.3, breath: 0, speed: 0.001, flow: 1 },
}
// Farbwolken: [Helligkeit, Chroma, Farbton-Versatz, Deckkraft, Größe, Tempo x, Tempo y, Startwinkel]
const CLOUDS = [
  [0.5, 0.16, -10, 0.95, 0.95, 0.7, 0.9, 0.0],
  [0.88, 0.07, 12, 0.9, 0.8, 1.1, 0.8, 2.1],
  [0.66, 0.16, 18, 0.75, 0.85, 0.9, 1.3, 4.0],
  [0.97, 0.02, 0, 0.65, 0.5, 1.4, 1.1, 1.0],
] as const
// Aura von außen nach innen: [Anteil der Reichweite, Farbton-Versatz, Deckkraft]
const WAVES = [
  [1, 16, 0.26],
  [0.6, 8, 0.34],
  [0.25, -6, 0.45],
] as const
const OFF = 4000

const cv = ref<HTMLCanvasElement>()
const ease = (cur: number, want: number, dt: number, tau: number) =>
  cur + (want - cur) * (1 - Math.exp(-dt / tau))
const a = { lvl: 0, e: 0.3, speed: 0.0006, flow: -1, ph: 0, spin: 0 }
let raf = 0
let last = 0

// Vier Obertöne mit eigenem Tempo, keiner dominiert: sonst bleibt eine Grundform (bei 3 ein Dreieck) stehen.
function blob(cx: number, cy: number, r: number, amp: number, lag: number) {
  const p = new Path2D()
  for (let k = 0; k <= 180; k++) {
    const th = (k / 180) * Math.PI * 2
    const rr =
      r +
      amp *
        (0.34 * Math.sin(2 * th + a.spin + a.ph * 1.1 - lag) +
          0.28 * Math.sin(3 * th - a.spin - a.ph * 1.6 + lag * 0.8 + 2.1) +
          0.24 * Math.sin(4 * th + a.ph * 1.3 - lag * 1.2 + 4.2) +
          0.14 * Math.sin(5 * th - a.ph * 2 + lag + 1))
    const x = cx + Math.cos(th) * rr
    const y = cy + Math.sin(th) * rr
    if (k) p.lineTo(x, y)
    else p.moveTo(x, y)
  }
  p.closePath()
  return p
}

// Nur den Schatten zeichnen: die Form liegt außerhalb, ihr Schatten fällt an die richtige Stelle.
// So hat jede Welle eine weiche Kante statt einer Linie. shadowBlur/-Offset ignorieren die
// Transformation, daher mal Pixeldichte.
function soft(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  color: string,
  blur: number,
  dpr: number,
) {
  ctx.save()
  ctx.translate(-OFF, 0)
  ctx.shadowOffsetX = OFF * dpr
  ctx.shadowBlur = blur * dpr
  ctx.shadowColor = color
  ctx.fillStyle = '#000'
  ctx.fill(path)
  ctx.restore()
}

function frame(t: number) {
  raf = requestAnimationFrame(frame)
  const el = cv.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  const dpr = devicePixelRatio || 1
  const w = el.clientWidth
  const h = el.clientHeight
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const dt = Math.min(t - last, 50) // nach Tab-Wechsel nicht springen
  last = t

  const m = MOOD[props.state]
  const want = still ? 0 : props.level()
  a.lvl = ease(a.lvl, want, dt, want > a.lvl ? 45 : 120)
  const breath = still ? 0.5 : Math.sin((t / 4200) * Math.PI * 2) * 0.5 + 0.5
  a.e = ease(a.e, m.floor + m.breath * breath + m.voice * a.lvl, dt, 140)
  a.speed = ease(a.speed, m.speed, dt, 600)
  a.flow = ease(a.flow, m.flow, dt, 600)
  if (!still) {
    a.ph += dt * a.speed
    a.spin += dt * (props.state === 'think' ? 0.0009 : 0.0001)
  }

  const root = document.documentElement
  const hue = Number(root.style.getPropertyValue('--a-hue')) || 38
  const dark = root.dataset.theme !== 'light'
  const col = (l: number, c: number, dh: number, al = 1) => `oklch(${l} ${c} ${hue + dh} / ${al})`
  const cx = w / 2
  const cy = h / 2
  const base = Math.min(w, h) * 0.22
  const R = base * (0.95 + 0.1 * a.e)
  const reach = base * (0.1 + 0.3 * a.e)
  const amp = base * (0.05 + 0.09 * a.e)

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  for (const [f, dh, al] of WAVES)
    soft(
      ctx,
      blob(cx, cy, R + reach * f, amp * (0.6 + 0.7 * f), a.flow * f * 1.8),
      col(dark ? 0.7 : 0.74, 0.14, dh, al * (dark ? 1.1 : 1)),
      base * (0.035 + 0.075 * f),
      dpr,
    )
  const core = blob(cx, cy, R, amp * 0.08, 0)
  ctx.save()
  ctx.clip(core)
  ctx.fillStyle = col(0.7, 0.13, 0)
  ctx.fill(core)
  for (const [l, c, dh, al, size, fx, fy, off] of CLOUDS) {
    const x = cx + Math.cos(a.ph * fx + off + a.spin) * R * 0.45
    const y = cy + Math.sin(a.ph * fy + off * 1.7 + a.spin) * R * 0.45
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * size)
    g.addColorStop(0, col(l, c, dh, al))
    g.addColorStop(1, col(l, c, dh, 0))
    ctx.fillStyle = g
    ctx.fill(core)
  }
  ctx.restore()
}

onMounted(() => {
  last = performance.now()
  raf = requestAnimationFrame(frame)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <canvas ref="cv" class="jv-orb" aria-hidden="true"></canvas>
</template>

<style scoped>
.jv-orb {
  display: block;
  width: 100%;
  height: 260px;
}
</style>
