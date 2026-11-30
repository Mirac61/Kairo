// Ideen aus der Schnelleingabe: neueste oben unter „# Ideen“ in einer Notiz.
// Ohne Importe aus @/…, damit node --test das Modul lädt.
export const IDEAS_PATH = 'Ideen.md'

export function addIdea(content: string, text: string, day: string): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const line = `- ${day} ${text.trim().replace(/\s*[\r\n]+\s*/g, ' ')}`
  const lines = (content || '# Ideen').split(/\r?\n/)
  const head = lines.findIndex((l) => /^# Ideen[ \t]*$/.test(l))
  if (head >= 0) {
    let at = head + 1
    while (lines[at]?.trim() === '') at++
    // Genau eine Leerzeile unter der Überschrift; die Datei endet mit einem Zeilenumbruch.
    const rest = lines.slice(at)
    return [...lines.slice(0, head + 1), '', line, ...(rest.length ? rest : [''])].join(eol)
  }
  // Ohne Überschrift ganz nach oben, bei Frontmatter direkt dahinter.
  const close = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  const rest = lines.slice(close + 1)
  const gap = /^[-*+] /.test(rest[0] ?? '') ? [] : ['']
  return [...lines.slice(0, close + 1), line, ...gap, ...rest].join(eol)
}

export type IdeaIO = {
  read(path: string): Promise<{ content: string; mtime: string }>
  create(path: string): Promise<{ mtime?: string }>
  save(path: string, content: string, mtime: string): Promise<unknown>
}

const status = (err: unknown) => (err as { status?: number } | null)?.status

async function load(io: IdeaIO): Promise<{ content: string; mtime: string }> {
  try {
    return await io.read(IDEAS_PATH)
  } catch (err) {
    if (status(err) !== 404) throw err
  }
  const { mtime = '' } = await io.create(IDEAS_PATH)
  return { content: '', mtime }
}

// Nie mit force: bei einem Konflikt (409, auch beim Anlegen) genau einmal neu lesen.
export async function saveIdea(text: string, day: string, io: IdeaIO): Promise<void> {
  const attempt = async () => {
    const note = await load(io)
    await io.save(IDEAS_PATH, addIdea(note.content, text, day), note.mtime)
  }
  try {
    await attempt()
  } catch (err) {
    if (status(err) !== 409) throw err
    await attempt()
  }
}
