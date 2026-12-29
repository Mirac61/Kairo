<script setup lang="ts">
import { ref, watch } from 'vue'
import { errorMessage, fetchFile } from '@/api/client'
import { loadPdfjs } from '@/composables/usePdfRender'
import { t } from '@/lib/i18n'
import { labelBoxes, type PageText } from '@/lib/study'

// Eine PDF-Seite, auf der label abgedeckt ist, nach der Antwort nur noch umrahmt. Abgedeckt wird im Bild selbst,
// und die Seite erscheint nur, wenn der Begriff gefunden ist: Sonst stünde die Lösung offen da.
const props = defineProps<{ path: string; page: number; label: string; covered: boolean }>()

const canvas = ref<HTMLCanvasElement>()
const note = ref(t('Seite wird geladen …'))
const ready = ref(false)

async function draw() {
  let task
  try {
    const [pdfjs, file] = await Promise.all([loadPdfjs(), fetchFile(props.path)])
    task = pdfjs.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()) })
    const page = await (await task.promise).getPage(props.page)
    const viewport = page.getViewport({ scale: 1600 / page.getViewport({ scale: 1 }).width })
    const off = document.createElement('canvas')
    ;[off.width, off.height] = [Math.ceil(viewport.width), Math.ceil(viewport.height)]
    await page.render({ canvas: off, viewport }).promise
    const ctx = off.getContext('2d')!
    const content = await page.getTextContent()
    const items = content.items.filter((x) => 'str' in x) as PageText[]
    // Die Schriftart (Serifen, Code) bestimmt, wo in einer Zeile der Begriff sitzt.
    const boxes = labelBoxes(items, props.label, (s, font = '') => {
      ctx.font = `16px ${content.styles[font]?.fontFamily ?? 'sans-serif'}`
      return ctx.measureText(s).width
    })
    if (!boxes.length) {
      note.value = t('Die Stelle ist auf Seite {n} nicht als Text zu finden.', { n: props.page })
      return
    }
    ctx.lineWidth = 4
    ctx.strokeStyle = '#2563eb'
    ctx.fillStyle = '#dbeafe'
    for (const box of boxes) {
      ctx.beginPath()
      for (const [x, y] of box)
        ctx.lineTo(...(viewport.convertToViewportPoint(x, y) as [number, number]))
      ctx.closePath()
      if (props.covered) ctx.fill()
      ctx.stroke()
    }
    const el = canvas.value
    if (!el) return
    ;[el.width, el.height] = [off.width, off.height]
    el.getContext('2d')!.drawImage(off, 0, 0)
    ready.value = true
  } catch (e) {
    note.value = errorMessage(e)
  } finally {
    void task?.destroy()
  }
}

watch(() => props.covered, draw, { immediate: true })
</script>

<template>
  <figure class="sf">
    <canvas
      v-show="ready"
      ref="canvas"
      role="img"
      :aria-label="$t('Seite {n} der Unterlage', { n: page })"
    />
    <figcaption>{{ ready ? $t('Seite {n} der Unterlage', { n: page }) : note }}</figcaption>
  </figure>
</template>

<style scoped>
.sf {
  margin: 0 0 24px;
}
.sf canvas {
  display: block;
  width: 100%;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-m);
}
.sf figcaption {
  margin-top: 6px;
  color: var(--tx-muted);
  font-size: var(--fs-m);
}
</style>
