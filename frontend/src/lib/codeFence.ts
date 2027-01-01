// Quiztexte kommen oft ohne ```-Zaun an: Code-Zeilen stehen dann als normaler Fließtext da. Diese Heuristik packt zusammenhängende
// Code-Zeilen (mind. zwei, mit ; { oder }) in einen Zaun und rückt bei fehlender Einrückung anhand der Klammern ein.
const KEYWORD = /^(if|else|while|for|do|switch|case|return|break|continue)\b/
const SIGNATURE = /^[A-Za-z_][\w\s*&<>:,]*\s[*&]?[A-Za-z_]\w*\s*\([^()]*\)\s*$/
const CALL = /^[A-Za-z_][\w.>-]*\s*\(.*\)\s*;?\s*$/

function codeLike(line: string): boolean {
  const s = line.trim()
  if (!s) return false
  if (/[;{}]$/.test(s)) return true
  if (KEYWORD.test(s) && (/\)$/.test(s) || /^(else|do)$/.test(s))) return true
  return SIGNATURE.test(s) && !/[.!?:]$/.test(s) && !/[äöüß]/i.test(s) && CALL.test(s) === false
}

function indent(lines: string[]): string[] {
  if (lines.some((l) => /^\s/.test(l))) return lines
  let depth = 0
  let single = false // Einrückung für if/else/while ohne Klammern
  return lines.map((raw) => {
    const s = raw.trim()
    if (s.startsWith('}')) depth = Math.max(0, depth - 1)
    const pad = depth + (single && !s.startsWith('{') && !s.startsWith('}') ? 1 : 0)
    const out = '    '.repeat(pad) + s
    if (s.endsWith('{')) depth++
    const opener = /^(if|else|while|for)\b/.test(s) && !s.endsWith('{') && !s.endsWith(';')
    single = opener || (/^else$/.test(s) ? true : false)
    return out
  })
}

export function fenceCode(text: string): string {
  if (!text) return text
  const lines = text.split('\n')
  const at = (k: number) => lines[k] ?? ''
  const out: string[] = []
  let inFence = false
  for (let i = 0; i < lines.length;) {
    if (/^\s*(```|~~~)/.test(at(i))) {
      inFence = !inFence
      out.push(at(i++))
      continue
    }
    if (inFence || !codeLike(at(i))) {
      out.push(at(i++))
      continue
    }
    let j = i
    while (j < lines.length && codeLike(at(j))) j++
    const run = lines.slice(i, j)
    const strong = run.filter((l) => /[;{}]$/.test(l.trim())).length
    if (run.length >= 2 && strong >= 1) {
      if (out.length && out[out.length - 1]?.trim()) out.push('')
      out.push('```c', ...indent(run), '```')
      if (j < lines.length && at(j).trim()) out.push('')
    } else out.push(...run)
    i = j
  }
  return out.join('\n')
}
