import type { Ref } from 'vue'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist'
import type { Page } from '@/lib/annotate'

const MAX_PIXELS = 8e6 // je Seite (A4 bei 200 % und Pixeldichte 1,5 passt knapp)
const BUDGET = 24e6 // Summe über alle gerenderten Seiten, ca. 96 MB Bitmaps
const MAX_DPR = 1.5 // Retina (2) kostet fast doppelt so viel Speicher bei kaum sichtbarem Unterschied

export type OutlineItem = { title: string; page: number; items: OutlineItem[] } // page: 0-basiert, -1 = Ziel nicht auflösbar

export async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

// PDF-Seiten rendern: nur sichtbare (±½ Bildschirm), scharf für Zoom × Pixeldichte, innerhalb eines Pixelbudgets.
// Die Seiten im scroller tragen die Klasse .fe-page und data-i; ihre Canvas meldet setCanvas(i).
export function usePdfRender(
  zoom: Ref<number>,
  pages: Ref<Page[]>,
  scroller: Ref<HTMLElement | undefined>,
) {
  let pdf: PDFDocumentProxy | null = null
  let pdfPages: PDFPageProxy[] = []
  const canvases: (HTMLCanvasElement | null)[] = []
  const setCanvas = (i: number) => (el: unknown) => (canvases[i] = el as HTMLCanvasElement | null)
  const rendered = new Map<number, number>() // Seite → gerenderte Skala
  // Unsichtbarer Text über dem Canvas, damit man ihn markieren und kopieren kann; skaliert per CSS mit dem Zoom.
  const textDivs: (HTMLElement | null)[] = []
  const setText = (i: number) => (el: unknown) => (textDivs[i] = el as HTMLElement | null)
  const texts = new Map<number, TextLayer>()
  let pdfjs: Awaited<ReturnType<typeof loadPdfjs>>
  const tasks = new Map<number, RenderTask>()
  const visible = new Set<number>()
  let observer: IntersectionObserver | null = null
  let renderTimer = 0

  // Öffnet eine PDF, gibt die vorige frei und liefert die Seitenmaße.
  async function open(bytes: ArrayBuffer): Promise<Page[]> {
    // ponytail: ohne cMaps, Standardschriften und WASM-Decoder von pdf.js (seltene CJK-/JPEG-2000-PDFs zeigen dann Lücken); bei Bedarf nach public/ kopieren.
    pdfjs = await loadPdfjs()
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise
    const list = await Promise.all(
      Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)),
    )
    for (const i of tasks.keys()) cancel(i)
    for (const i of texts.keys()) dropText(i)
    void pdf?.loadingTask.destroy()
    ;[pdf, pdfPages] = [doc, list]
    rendered.clear()
    return list.map((p) => {
      const v = p.getViewport({ scale: 1 })
      return { w: v.width, h: v.height, t: v.transform }
    })
  }

  // Eingebettetes Inhaltsverzeichnis; leer, wenn die PDF keines hat oder es sich nicht lesen lässt.
  async function outline(): Promise<OutlineItem[]> {
    const doc = pdf
    if (!doc) return []
    const pageOf = async (dest: unknown): Promise<number> => {
      try {
        const d =
          typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[] | null)
        const ref = d?.[0]
        if (typeof ref === 'number') return ref
        return ref ? await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0]) : -1
      } catch {
        return -1
      }
    }
    type Raw = { title: string; dest: unknown; items: Raw[] }
    const walk = (list: Raw[]): Promise<OutlineItem[]> =>
      Promise.all(
        list.map(async (n) => ({
          title: n.title.trim(),
          page: await pageOf(n.dest),
          items: await walk(n.items),
        })),
      )
    try {
      return await walk(((await doc.getOutline()) ?? []) as Raw[])
    } catch {
      return []
    }
  }

  function observe() {
    observer?.disconnect()
    if (!pdf || !scroller.value) return
    observer = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const i = Number((en.target as HTMLElement).dataset.i)
          if (en.isIntersecting) visible.add(i)
          else {
            visible.delete(i)
            free(i)
          }
        }
        scheduleRender(0)
      },
      { root: scroller.value, rootMargin: '50% 0px' },
    )
    scroller.value.querySelectorAll('.fe-page').forEach((el) => observer!.observe(el))
  }

  function scheduleRender(delay = 150) {
    clearTimeout(renderTimer)
    renderTimer = window.setTimeout(() => visible.forEach((i) => void renderPage(i)), delay)
  }

  async function renderText(i: number) {
    const [page, container] = [pdfPages[i], textDivs[i]]
    if (!page || !container || texts.has(i)) return
    const layer = new pdfjs.TextLayer({
      textContentSource: page.streamTextContent(),
      container,
      viewport: page.getViewport({ scale: 1 }),
    })
    texts.set(i, layer)
    try {
      await layer.render()
      if (texts.get(i) !== layer) return
      const end = document.createElement('div')
      end.className = 'endOfContent'
      container.append(end)
    } catch {
      // abgebrochen
    }
  }

  function dropText(i: number) {
    texts.get(i)?.cancel()
    texts.delete(i)
    textDivs[i]?.replaceChildren()
  }

  async function renderPage(i: number) {
    const [page, canvas, pg] = [pdfPages[i], canvases[i], pages.value[i]]
    if (!page || !canvas || !pg) return
    void renderText(i)
    // Budget gleichmäßig auf alle Seiten im Puffer verteilen, damit starker Zoom nicht über 1 GB geht.
    const area =
      [...visible].reduce(
        (a, j) => a + (pages.value[j] ? pages.value[j].w * pages.value[j].h : 0),
        0,
      ) || pg.w * pg.h
    const scale = Math.min(
      zoom.value * Math.min(window.devicePixelRatio, MAX_DPR),
      Math.sqrt(MAX_PIXELS / (pg.w * pg.h)),
      Math.sqrt(BUDGET / area),
    )
    if (Math.abs((rendered.get(i) ?? 0) - scale) < 1e-3) return
    cancel(i)
    // Erst offscreen rendern, dann umkopieren: beim Zoomen bleibt das alte Bild stehen, statt weiß zu blitzen.
    const off = document.createElement('canvas')
    const viewport = page.getViewport({ scale })
    ;[off.width, off.height] = [Math.ceil(viewport.width), Math.ceil(viewport.height)]
    const task = page.render({ canvas: off, viewport })
    tasks.set(i, task)
    try {
      await task.promise
      if (tasks.get(i) !== task) return
      tasks.delete(i)
      ;[canvas.width, canvas.height] = [off.width, off.height]
      canvas.getContext('2d')!.drawImage(off, 0, 0)
      rendered.set(i, scale)
    } catch {
      // abgebrochen
    } finally {
      off.width = off.height = 0 // Safari gibt Canvas-Speicher sonst erst spät frei
    }
  }

  function cancel(i: number) {
    tasks.get(i)?.cancel()
    tasks.delete(i)
  }
  function free(i: number) {
    cancel(i)
    dropText(i)
    pdfPages[i]?.cleanup() // Zeichenbefehle der Seite freigeben; nach cancel, sonst bricht es den Render ab
    const c = canvases[i]
    if (c) c.width = c.height = 0
    rendered.delete(i)
  }

  function dispose() {
    observer?.disconnect()
    clearTimeout(renderTimer)
    for (const i of tasks.keys()) cancel(i)
    for (const i of texts.keys()) dropText(i)
    void pdf?.loadingTask.destroy()
  }

  return { open, outline, observe, scheduleRender, setCanvas, setText, dispose }
}
