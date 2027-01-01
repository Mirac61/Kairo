<script lang="ts">
import { ref } from 'vue'
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { RangeSetBuilder } from '@codemirror/state'
import { syntaxHighlighting } from '@codemirror/language'
import { tagHighlighter, tags } from '@lezer/highlight'
import { config } from 'md-editor-v3'
import { slugify } from '@/lib/noteFiles'

const lineNoPlugin = ViewPlugin.fromClass(
  class {
    decorations
    constructor(view: EditorView) {
      this.decorations = this.build(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view)
    }
    build(view: EditorView) {
      const b = new RangeSetBuilder<Decoration>()
      for (const { from, to } of view.visibleRanges) {
        let pos = from
        while (pos <= to) {
          const line = view.state.doc.lineAt(pos)
          b.add(
            line.from,
            line.from,
            Decoration.line({ attributes: { 'data-ln': String(line.number) } }),
          )
          pos = line.to + 1
        }
      }
      return b.finish()
    }
  },
  { decorations: (v) => v.decorations },
)

// $…$ und $$…$$ rendert md-editor über die KaTeX-Schnittstelle; dahinter steckt MathJax (lib/tex, eigener Chunk wie bei den
// Lernkarten). Der Chunk lädt erst bei der ersten Formel; bis dahin bleibt sie leer, texReady++ rendert die Vorschau dann neu.
let tex: typeof import('@/lib/tex') | undefined
const texReady = ref(0)
const mathjaxAsKatex = {
  renderToString(src: string, o: { displayMode: boolean }) {
    if (tex) return tex.texToSvg(src, o.displayMode)
    void import('@/lib/tex').then((m) => {
      tex = m
      texReady.value++
    })
    return ''
  },
}

// Rechtschreibprüfung des Browsers bzw. von macOS (rote Wellenlinie, Vorschläge per Rechtsklick); CodeMirror schaltet sie sonst ab.
// ![[Name]] und ![[Name|900]] wie in Obsidian: ein <img data-wiki>, das sanitize (previewImages) zum Pfad auflöst.
// [[Name]], [[Name|Alias]], [[Name#Überschrift]]: ein <a data-wikilink>, das sanitize (previewWikiLinks) zur Notiz auflöst.
config({
  editorExtensions: { katex: { instance: mathjaxAsKatex } },
  codeMirrorExtensions: (exts) => [
    ...exts,
    {
      type: 'spellcheck',
      extension: EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on' }),
    },
    {
      type: 'lineNumbers',
      extension: lineNoPlugin,
    },
    // Feste Klassen für Markdown-Tokens (CodeMirror vergibt sonst nur wechselnde Hash-Namen), gestylt unten wie in Bear/iA Writer
    {
      type: 'kairoTokens',
      extension: syntaxHighlighting(
        tagHighlighter([
          { tag: tags.heading1, class: 'tk-h1' },
          { tag: tags.heading2, class: 'tk-h2' },
          { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], class: 'tk-h3' },
          { tag: tags.processingInstruction, class: 'tk-mark' },
          { tag: tags.monospace, class: 'tk-code' },
          { tag: tags.quote, class: 'tk-quote' },
          { tag: tags.url, class: 'tk-url' },
          { tag: tags.link, class: 'tk-link' },
          { tag: tags.atom, class: 'tk-mark' }, // [x] einer Aufgabe
        ]),
      ),
    },
  ],
  markdownItConfig: (md) => {
    // Überschriften bekommen einen Anker (slugify), damit [[Name#Abschnitt]] dorthin scrollen kann.
    const headingOpen =
      md.renderer.rules.heading_open ||
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
    md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
      const text = tokens[idx + 1]?.content ?? ''
      tokens[idx]!.attrSet('id', slugify(text))
      return headingOpen(tokens, idx, options, env, self)
    }
    md.inline.ruler.before('image', 'wikiEmbed', (state, silent) => {
      const m = /^!\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/.exec(state.src.slice(state.pos))
      if (!m) return false
      if (!silent) {
        const img = state.push('image', 'img', 0)
        img.attrs = [
          ['src', m[1]!.trim()],
          ['alt', ''],
          ['data-wiki', ''],
        ]
        const width = /^\d+/.exec(m[2] ?? '')?.[0]
        if (width) img.attrs.push(['width', width])
        img.children = []
      }
      state.pos += m[0].length
      return true
    })
    md.inline.ruler.before('link', 'wikiLink', (state, silent) => {
      const m = /^\[\[([^[\]\n]+)\]\]/.exec(state.src.slice(state.pos))
      if (!m) return false
      if (!silent) {
        state.push('link_open', 'a', 1).attrs = [
          ['href', '#'],
          ['data-wikilink', m[1]!],
        ]
        state.push('text', '', 0).content = parseWikiLink(m[1]!).label
        state.push('link_close', 'a', -1)
      }
      state.pos += m[0].length
      return true
    })
  },
})
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, watch } from 'vue'
import { MdEditor, type ExposeParam, type ToolbarNames } from 'md-editor-v3'
import 'md-editor-v3/lib/style.css'
import { ApiError, createNote, errorMessage, readNote, uploadFile } from '@/api/client'
import {
  assetName,
  drawingsIn,
  headingsOf,
  join,
  parseWikiLink,
  previewImages,
  previewWikiLinks,
  resolveLink,
  resolveNote,
} from '@/lib/noteFiles'
import { wikiCompletionSource } from '@/lib/noteAutocomplete'
import { drawingSrc, renderDrawing } from '@/lib/drawingPreview'
import { parentOf } from './NoteTree.vue'

// Markdown-Editor der Notizen. Mermaid, Prettier und Highlight lädt md-editor-v3 vom CDN; sie sind abgeschaltet
// (Kairo läuft lokal). Formeln rendert MathJax (oben, mathjaxAsKatex). Bilder landen über uploadImages neben der Notiz.
// drawingRev: NotesView erhöht ihn nach dem Speichern einer Zeichnung und alle 5 s; eingebettete Zeichnungen prüfen dann ihre mtime.
// files: alle Dateien im Notizordner, für ![[Name]] (Suche nach dem Namen wie in Obsidian). scrollHeading: Ziel-Überschrift.
const props = defineProps<{
  path: string
  drawingRev?: number
  files?: string[]
  scrollHeading?: string
}>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{
  uploaded: []
  error: [string]
  open: [string]
  openNote: [string, string]
  createNote: [string]
}>()

// Nur die Vorschau-Umschalter: Formatierung wird als Markdown getippt, Bilder kommen per ⌘V oder Drag & Drop.
const TOOLBAR: ToolbarNames[] = ['=', 'preview', 'previewOnly']

// Eingefügte Bilder (⌘V, Toolbar) landen in assets/ neben der Notiz; der Link ist relativ, damit VSCodium sie genauso zeigt.
const ASSETS = 'assets'
async function uploadImages(files: File[], done: (urls: string[]) => void) {
  const p = props.path
  const now = new Date()
  const dir = join(parentOf(p), ASSETS)
  try {
    await createNote(dir, true).catch((e) => {
      if (!(e instanceof ApiError && e.status === 409)) throw e
    }) // 409: gibt es schon
    const names: string[] = []
    for (const [i, f] of files.entries()) {
      const name = assetName(p, f.type, now, i, files.length)
      await uploadFile(join(dir, name), f)
      names.push(`${ASSETS}/${encodeURI(name)}`)
    }
    done(names)
    emit('uploaded')
  } catch (e) {
    emit('error', errorMessage(e))
  }
}
// Bilder per Drag & Drop (Screenshot-Vorschau von macOS, Finder, Browser) gehen wie ⌘V nach assets/, eingefügt dort, wo
// die Maus losgelassen wird. Ohne Bild übernimmt CodeMirror den Drop (Textdateien als Text).
function dropImages(e: DragEvent) {
  const files = [...(e.dataTransfer?.files ?? [])].filter((f) =>
    /^image\/(png|jpeg|gif|webp)$/.test(f.type),
  )
  const view = editor.value?.getEditorView()
  if (!files.length || !view) return
  e.preventDefault()
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
  if (pos != null) view.dispatch({ selection: { anchor: pos } })
  void uploadImages(files, (urls) => {
    const at = view.state.selection.main.head // mitten in einer Zeile: Bild in eine eigene Zeile
    const nl = at > 0 && view.state.sliceDoc(at - 1, at) !== '\n' ? '\n' : ''
    editor.value?.insert(() => ({ targetValue: nl + urls.map((u) => `![](${u})\n`).join('') }))
  })
}

// Eingebettete Zeichnungen (![](x.excalidraw)): sanitize ist synchron und nimmt fertige Bilder aus dem Cache. Fehlt eins,
// rendert drawingPreview es nach; rendered++ gibt sanitize eine neue Identität, und md-editor rendert die Vorschau neu.
const rendered = ref(0)
let drawings: string[] = []
const redraw = (ps: string[]) =>
  void Promise.all(ps.map((p) => renderDrawing(p).catch(() => false))).then((r) => {
    if (r.includes(true)) rendered.value++
  })
const sanitize = computed(() => {
  void rendered.value
  void texReady.value
  const files = props.files ?? []
  return (html: string) => {
    const dir = parentOf(props.path)
    const out = previewWikiLinks(
      previewImages(html, props.path, drawingSrc, (name) => resolveLink(name, dir, files)),
      (name) => (name ? resolveNote(name, dir, files) : props.path),
    )
    drawings = drawingsIn(out)
    redraw(drawings.filter((p) => !drawingSrc(p)))
    return out
  }
})
watch(
  () => props.drawingRev,
  () => redraw(drawings),
)

// Autovervollständigung für [[…]] und ![[…]]: md-editor-v3 reicht CompletionSources an CodeMirror weiter.
const completions = computed(() => [
  wikiCompletionSource({
    path: props.path,
    files: props.files ?? [],
    readHeadings: (p) => readNote(p).then((n) => headingsOf(n.content)),
  }),
])

// [[Name#Abschnitt]]: nach dem Öffnen zur Überschrift in der Vorschau scrollen.
const root = ref<HTMLElement>()
watch(
  () => props.scrollHeading,
  (h) => {
    if (!h) return
    editor.value?.togglePreview(true) // Anker gibt es nur in der Vorschau, und die ist standardmäßig aus
    void nextTick(() => {
      root.value
        ?.querySelector(`.md-editor-preview [id="${CSS.escape(slugify(h))}"]`)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    })
  },
)

// Bilder in der Vorschau öffnen sich per Klick in voller Auflösung in einem neuen Tab, Zeichnungen links in Kairo, [[Links]] die Notiz
// (mit Überschrift für [[Name#Abschnitt]]); ein unaufgelöster Link (md-wiki-unresolved) meldet den Namen, damit die Ansicht die Notiz anlegen kann.
function openPreviewImage(e: MouseEvent) {
  const link = (e.target as HTMLElement).closest<HTMLAnchorElement>(
    '.md-editor-preview a.md-wikilink',
  )
  if (link) {
    e.preventDefault()
    if (link.dataset.note) emit('openNote', link.dataset.note, link.dataset.heading || '')
    else if (link.dataset.name) emit('createNote', link.dataset.name)
    return
  }
  const img = (e.target as HTMLElement).closest<HTMLImageElement>('.md-editor-preview img')
  if (img?.dataset.drawing) emit('open', img.dataset.drawing)
  else if (img) window.open(img.src, '_blank')
}

// Export: ZIP mit der Notiz und allem, was die Vorschau einbettet (Zeichnungen, Bilder, PDFs), Pfade ab der Wurzel wie im
// Notizordner; dazu die Vorschau hell als PDF über den Druckdialog. shortcut: PDF nur per Druckdialog („Als PDF sichern“),
// kein Direkt-Download; dafür bräuchte es eine HTML-zu-PDF-Bibliothek. Ist die Vorschau aus, schaltet sie kurz ein.
const editor = ref<ExposeParam>()
async function exportNote() {
  try {
    let pv = root.value?.querySelector<HTMLElement>('.md-editor-preview')
    if (!pv) {
      if (text.value.includes('$')) tex ??= await import('@/lib/tex')
      editor.value?.togglePreview(true)
      await nextTick()
      pv = root.value
        ?.querySelector<HTMLElement>('.md-editor-preview')
        ?.cloneNode(true) as HTMLElement
      editor.value?.togglePreview(false)
    } else pv = pv.cloneNode(true) as HTMLElement
    if (!pv) return

    const files = new Set([props.path])
    for (const img of pv.querySelectorAll('img')) {
      const src = img.getAttribute('src') ?? ''
      const p = img.dataset.drawing
      if (p) {
        files.add(p)
        await renderDrawing(p).catch(() => false)
        img.src = drawingSrc(p) ?? src
      } else if (src.startsWith('/api/files/')) files.add(decodeURIComponent(src.slice(11)))
    }
    const a = document.createElement('a')
    a.href = `/api/export.zip?${new URLSearchParams([...files].map((p) => ['path', p]))}`
    a.download = ''
    a.click()

    await printPreview(pv, props.path.replace(/^.*\//, '').replace(/\.md$/i, ''))
  } catch (e) {
    emit('error', errorMessage(e))
  }
}

// Druckt die Vorschau in einem unsichtbaren iframe mit den Styles der Seite; .nd samt data-v-Attribut trägt die scoped Regeln.
async function printPreview(pv: HTMLElement, title: string) {
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;width:0;height:0;border:0'
  document.body.append(f)
  const doc = f.contentDocument!
  const css = [...document.querySelectorAll('style, link[rel="stylesheet"]')]
  doc.open()
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8">${css.map((n) => n.outerHTML).join('')}` +
      '<style>@page{margin:16mm}body{margin:0;background:#fff}.nd,.md-editor{display:block!important;overflow:visible!important;background:none!important}' +
      '.md-editor-preview{max-width:none!important;padding:0!important}</style></head><body></body></html>',
  )
  doc.close()
  for (const at of document.documentElement.attributes)
    doc.documentElement.setAttribute(at.name, at.value)
  doc.documentElement.dataset.theme = 'light'
  doc.title = title // Chrome und Safari schlagen ihn als Dateinamen der PDF vor
  const shell = doc.importNode(root.value!, false)
  const md = doc.createElement('div')
  md.className = 'md-editor'
  md.append(doc.importNode(pv, true))
  shell.append(md)
  doc.body.append(shell)
  await Promise.all(
    [...doc.querySelectorAll('link')].map((l) => new Promise((r) => (l.onload = l.onerror = r))),
  )
  await Promise.all([...doc.images].map((i) => i.decode().catch(() => {})))
  await doc.fonts.ready
  f.contentWindow!.addEventListener('afterprint', () => f.remove())
  f.contentWindow!.print()
}
defineExpose({ exportNote })

// md-editor-v3 bekommt das Theme als Prop; Kairo schaltet es über data-theme an <html>.
const dark = ref(document.documentElement.dataset.theme !== 'light')
const themeObserver = new MutationObserver(() => {
  dark.value = document.documentElement.dataset.theme !== 'light'
})
themeObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
})
onBeforeUnmount(() => themeObserver.disconnect())
</script>

<template>
  <div ref="root" class="nd" @click="openPreviewImage">
    <MdEditor
      ref="editor"
      v-model="text"
      :theme="dark ? 'dark' : 'light'"
      language="en-US"
      preview-theme="default"
      :toolbars="TOOLBAR"
      :preview="false"
      :footers="[]"
      :sanitize="sanitize"
      :completions="completions"
      no-highlight
      no-mermaid
      no-prettier
      no-echarts
      @on-upload-img="uploadImages"
      @on-drop="dropImages"
    />
  </div>
</template>

<style scoped>
.nd {
  /* Lesetext: gedämpftes Weiß statt Grau/Weiß-Sprung, Überschriften nur etwas heller */
  --nd-ink: color-mix(in oklab, var(--tx-primary) 78%, var(--bg-0));
  --nd-ink-strong: color-mix(in oklab, var(--tx-primary) 90%, var(--bg-0));
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.nd :deep(.md-editor-preview iframe.md-pdf) {
  display: block;
  width: 100%;
  height: 75vh;
  border: 1px solid var(--br-subtle);
  border-radius: var(--r-s);
}
.nd :deep(.md-editor-preview img) {
  cursor: zoom-in;
}
.nd :deep(.md-editor-preview a.md-wiki-unresolved) {
  color: var(--tx-muted);
  text-decoration: underline dotted;
  cursor: not-allowed;
}
.nd :deep(.md-editor-preview img[data-drawing]) {
  cursor: pointer;
}
.nd :deep(.md-editor-katex-block) {
  text-align: center;
  overflow-x: auto;
}

/* md-editor-v3 an die Kairo-Tokens anpassen (gilt für Dark und Light, weil die Tokens mitwechseln). */
.nd :deep(.md-editor) {
  --md-color: var(--nd-ink);
  --md-hover-color: var(--tx-primary);
  --md-bk-color: var(--bg-0);
  --md-bk-color-outstand: var(--bg-2);
  --md-bk-hover-color: var(--bg-hover);
  --md-border-color: var(--br-subtle);
  --md-border-hover-color: var(--br-strong);
  --md-border-active-color: var(--br-strong);
  --md-modal-mask: var(--scrim);
  --md-modal-shadow: var(--shadow-pop);
  --md-scrollbar-bg-color: transparent;
  --md-scrollbar-thumb-color: var(--br-default);
  --md-scrollbar-thumb-hover-color: var(--br-strong);
  --md-scrollbar-thumb-active-color: var(--br-strong);
  flex: 1;
  min-height: 0;
  height: auto;
  border: 0;
  border-radius: 0;
  font-family: var(--font-ui);
}
.nd :deep(.md-editor .md-editor-toolbar-wrapper) {
  padding: 4px 16px;
  border-bottom-color: var(--br-subtle);
}
.nd :deep(.md-editor .md-editor-toolbar-item) {
  color: var(--tx-secondary);
}
/* Ruhig: Eine Spalte (Vorschau über das Auge), die Leiste ist gedämpft und wird beim Zeigen auf sie voll sichtbar. Platz bleibt, damit nichts springt. */
@media (hover: hover) {
  .nd :deep(.md-editor .md-editor-toolbar-wrapper) {
    border-bottom-color: transparent;
    transition: opacity var(--dur) var(--ease);
  }
  .nd :deep(.md-editor .md-editor-toolbar-wrapper:not(:hover, :focus-within)) {
    opacity: 0.24;
  }
}
@media (max-width: 760px) {
  .nd :deep(.md-editor .md-editor-toolbar-wrapper) {
    padding: 4px 8px;
    overflow-x: auto;
  }
  /* Handy: keine Zeilennummern, die volle Breite gehört dem Text */
  .nd :deep(.md-editor .cm-editor .cm-line) {
    padding-left: 0;
  }
  .nd :deep(.md-editor .cm-editor .cm-line::before) {
    display: none;
  }
  .nd :deep(.md-editor .cm-editor .cm-content) {
    padding-top: 16px;
  }
}
/* auf .cm-scroller, weil md-editor dort Menlo und 20px Zeilenhöhe setzt */
.nd :deep(.md-editor .cm-scroller) {
  padding: 0 8px;
  font-family: var(--font-ui);
  font-size: var(--fs-l);
  line-height: 1.8;
  color: var(--nd-ink);
}
/* Schreibspalte: begrenzte Zeilenlänge, mittig, nicht-kopierbare Zeilennummern am linken Rand */
.nd :deep(.md-editor .cm-content) {
  flex: 0 1 74ch !important; /* CodeMirror setzt sonst inline flex-basis (gemessene Zeilenbreite) und die Spalte fällt zusammen */
  max-width: 74ch;
  margin: 0 auto;
  padding: 56px 0 40vh; /* Luft oben, und die letzte Zeile lässt sich bis zur Mitte hochscrollen */
}
.nd :deep(.md-editor .cm-line) {
  position: relative;
  padding-left: 46px;
}
.nd :deep(.md-editor .cm-line::before) {
  content: attr(data-ln);
  position: absolute;
  left: 0;
  width: 34px;
  box-sizing: border-box;
  padding-right: 10px;
  border-right: 1px solid color-mix(in oklab, var(--br-subtle) 85%, transparent);
  text-align: right;
  white-space: nowrap;
  font: 400 var(--fs-xs)/1.8 var(--font-mono);
  color: color-mix(in oklab, var(--tx-muted) 45%, transparent);
  user-select: none;
  pointer-events: none;
}
.nd :deep(.md-editor .cm-activeLine) {
  background: color-mix(in oklab, var(--tx-primary) 2.5%, transparent);
  border-radius: var(--r-s);
}
.nd :deep(.md-editor .cm-activeLine::before) {
  color: var(--a-blue-hi);
  border-right-color: color-mix(in oklab, var(--a-blue-hi) 50%, transparent);
}
/* Schreiben wie in Bear/iA Writer: Überschriften in echter Größe, Markdown-Zeichen in ruhigem Ember */
.nd :deep(.tk-h1),
.nd :deep(.tk-h2),
.nd :deep(.tk-h3) {
  color: var(--nd-ink-strong);
  font-weight: 600;
  line-height: 1.3;
}
.nd :deep(.tk-h1) {
  font-size: 1.72em;
  letter-spacing: -0.028em;
}
.nd :deep(.tk-h2) {
  font-size: 1.3em;
  letter-spacing: -0.018em;
}
.nd :deep(.tk-h3) {
  font-size: 1.1em;
  letter-spacing: -0.01em;
}
.nd :deep(.tk-mark) {
  color: var(--br-strong);
  font-family: var(--font-mono);
  font-weight: 400;
}
.nd :deep(.tk-code) {
  font-family: var(--font-mono);
  font-size: 0.85em;
  color: var(--tx-primary);
  background: var(--bg-2);
  border: 1px solid var(--br-default);
  padding: 1px 6px;
  border-radius: var(--r-s);
}
.nd :deep(.tk-quote) {
  color: var(--tx-secondary);
  font-style: italic;
}
.nd :deep(.tk-url) {
  color: var(--tx-muted);
  text-decoration: none;
}
.nd :deep(.tk-link) {
  color: var(--tx-primary);
  text-decoration: underline;
  text-decoration-color: color-mix(in oklab, var(--a-blue-hi) 65%, transparent);
  text-underline-offset: 4px;
}
/* Klammern und Adresse eines Links bleiben leise, nur der Linktext ist betont */
.nd :deep(.tk-link.tk-url),
.nd :deep(.tk-link.tk-mark) {
  color: var(--tx-disabled);
  text-decoration: none;
}
.nd :deep(.md-editor .cm-cursor) {
  border-left: 2px solid var(--a-blue-hi);
}
.nd :deep(.md-editor .cm-selectionBackground),
.nd :deep(.md-editor .cm-focused .cm-selectionBackground) {
  background: color-mix(in oklab, var(--a-blue-hi) 22%, transparent) !important;
}
.nd :deep(.md-editor .md-editor-preview-wrapper) {
  padding: 40px 28px 20vh;
}
.nd :deep(.md-editor .md-editor-preview) {
  margin-inline: auto;
  max-width: 72ch; /* lange Zeilen lesen sich schlecht, auch wenn nur die Vorschau offen ist */
  --md-theme-color: var(--nd-ink);
  --md-theme-heading-color: var(--nd-ink-strong);
  --md-theme-strong-color: var(--nd-ink-strong);
  --md-theme-link-color: var(--tx-primary);
  --md-theme-link-hover-color: var(--a-blue-tx);
  --md-theme-border-color: var(--br-subtle);
  --md-theme-bg-color: var(--bg-0);
  --md-theme-bg-color-inset: var(--bg-2);
  --md-theme-quote-color: var(--tx-secondary);
  --md-theme-quote-border: 2.5px solid var(--a-blue-hi);
  --md-theme-quote-bg-color: transparent;
  --md-theme-code-inline-color: var(--tx-primary);
  --md-theme-code-inline-bg-color: var(--bg-2);
  --md-theme-code-block-color: var(--tx-primary);
  --md-theme-code-block-bg-color: var(--bg-1);
  --md-theme-table-stripe-color: var(--bg-1);
  --md-theme-table-border-color: var(--br-subtle);
  --md-theme-table-td-border-color: var(--br-subtle);
  font: 400 var(--fs-l)/1.8 var(--font-ui);
  word-break: normal;
  overflow-wrap: anywhere; /* Standard ist break-all: bricht mitten im Wort */
}
.nd :deep(.md-editor .md-editor-preview h1) {
  font-size: 1.85em;
  font-weight: 600;
  letter-spacing: -0.028em;
  border-bottom: 1px solid var(--br-subtle);
  padding-bottom: 0.35em;
  margin-bottom: 0.8em;
}
.nd :deep(.md-editor .md-editor-preview h2) {
  font-size: 1.32em;
  font-weight: 600;
  letter-spacing: -0.018em;
  margin-top: 1.6em;
}
.nd :deep(.md-editor .md-editor-preview a) {
  text-decoration: underline;
  text-decoration-color: color-mix(in oklab, var(--a-blue-hi) 65%, transparent);
  text-underline-offset: 4px;
}
.nd :deep(.md-editor .md-editor-preview :not(pre) > code) {
  border: 1px solid var(--br-default);
  border-radius: var(--r-s);
  padding: 1px 6px;
  font-family: var(--font-mono);
  font-size: 0.85em;
}
.nd :deep(.md-editor .md-editor-preview blockquote) {
  padding-left: 16px;
  font-style: italic;
}
.nd :deep(.md-editor .md-editor-preview input[type='checkbox']) {
  accent-color: var(--a-blue-hi);
}
</style>

<style>
/* Zeichnungen sind hell gezeichnet; im Dunkeln invertieren wie Excalidraw selbst. Ungescoped, weil :global() in
   scoped CSS den Rest des Selektors verwirft und dann die ganze Seite träfe. */
[data-theme='dark'] .nd .md-editor-preview img[data-drawing] {
  filter: invert(93%) hue-rotate(180deg);
}
</style>
