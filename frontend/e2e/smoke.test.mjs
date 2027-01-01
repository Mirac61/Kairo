// Smoke-Tests gegen das echte Backend mit leerer Datenbank in einem Temp-Ordner.
// Voraussetzung: `make build` (das Binary enthält die WebUI). Starten: `pnpm e2e`.
// KAIRO_BIN zeigt auf ein anderes Binary, KAIRO_E2E_PORT wählt den Port (Standard 8813).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const skipTour = () => localStorage.setItem('kairo-tour-done', '1') // sonst startet der Rundgang über jeder Seite
const port = process.env.KAIRO_E2E_PORT ?? '8813'
const base = `http://127.0.0.1:${port}`
const dir = mkdtempSync(join(tmpdir(), 'kairo-e2e-'))
const env = {
  ...process.env,
  KAIRO_PORT: port,
  KAIRO_DB_PATH: join(dir, 'kairo.db'),
  KAIRO_TOKEN_PATH: join(dir, 'token'),
  KAIRO_CONFIG_PATH: join(dir, 'config.json'),
  KAIRO_NOTES_DIR: join(dir, 'notes'),
}
let server, browser, page

// Direkter API-Zugriff mit dem Token, wie die Extension ihn nutzt.
async function api(path, init = {}) {
  const token = readFileSync(env.KAIRO_TOKEN_PATH, 'utf8').trim()
  const res = await fetch(`${base}/api${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })
  assert.ok(res.ok, `${init.method ?? 'GET'} ${path}: ${res.status}`)
  return res.status === 204 ? null : res.json()
}

before(async () => {
  server = spawn(
    process.env.KAIRO_BIN ?? new URL('../../backend/bin/kairo', import.meta.url).pathname,
    { env, stdio: 'inherit' },
  )
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {
      /* startet noch */
    }
    if (i > 50) throw new Error('Backend startet nicht')
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' })
  await ctx.addInitScript(skipTour)
  page = await ctx.newPage()
})

after(async () => {
  await browser?.close()
  server?.kill()
})

test('Aufgabe anlegen', async () => {
  await page.goto(`${base}/tasks`)
  await page.getByLabel('Neue Aufgabe hinzufügen').fill('Smoke-Aufgabe 30m @heute')
  await page.keyboard.press('Enter')
  await page.locator('.task-row', { hasText: 'Smoke-Aufgabe' }).waitFor()
  const tasks = await api('/tasks')
  assert.equal(tasks.find((t) => t.title === 'Smoke-Aufgabe')?.estimated_minutes, 30)
})

test('Mehrere Zeilen einfügen legt mehrere Aufgaben an, Rückgängig löscht sie', async () => {
  await page.goto(`${base}/tasks`)
  await page.getByLabel('Neue Aufgabe hinzufügen').evaluate((el) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', 'Paste-Eins 15m\nPaste-Zwei !hoch\n')
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  })
  await page.getByText('2 Aufgaben angelegt').waitFor()
  const made = (await api('/tasks')).filter((t) => t.title.startsWith('Paste-'))
  assert.deepEqual(made.map((t) => [t.title, t.estimated_minutes, t.priority]).sort(), [
    ['Paste-Eins', 15, 'MEDIUM'],
    ['Paste-Zwei', 0, 'HIGH'],
  ])
  await page.locator('#toasts').getByRole('button', { name: 'Rückgängig' }).click()
  await page.locator('.task-row', { hasText: 'Paste-Eins' }).waitFor({ state: 'detached' })
  assert.equal((await api('/tasks')).filter((t) => t.title.startsWith('Paste-')).length, 0)
})

test('Wiederholungen planen legt vier Aufgaben an, Rückgängig nimmt sie zurück', async () => {
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title: 'Kapitel 3 lernen' }) })
  await page.goto(`${base}/tasks`)
  await page.locator('.task-row', { hasText: 'Kapitel 3 lernen' }).locator('.row-title').click()
  const aside = page.locator('.task-aside')
  await aside.getByRole('button', { name: 'Wiederholen planen' }).click()
  await page.getByText('Wiederholungen nach 1, 3, 7 und 14 Tagen geplant').waitFor()
  const reps = () =>
    api('/tasks').then((ts) => ts.filter((t) => t.title === 'Wiederholen: Kapitel 3 lernen'))
  assert.equal((await reps()).length, 4)
  await page.locator('#toasts').getByRole('button', { name: 'Rückgängig' }).click()
  await page.locator('#toasts .toast-item').waitFor({ state: 'detached' })
  for (let i = 0; i < 20 && (await reps()).length; i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal((await reps()).length, 0)
  await aside.getByRole('button', { name: 'Details schließen' }).click()
})

test('Timer starten und stoppen', async () => {
  // Die Karte oben bietet die nächste Aufgabe an; morgens (Planen) und abends (Rückblick) steht sie in der Liste.
  await page.goto(`${base}/today`)
  await page.getByText('Smoke-Aufgabe').first().waitFor()
  const now = page.locator('.st-hero')
  const row = page.locator('.st-row', { hasText: 'Smoke-Aufgabe' })
  if (await row.count()) {
    await row.hover()
    await row.getByRole('button', { name: 'Starten' }).click()
  } else await now.getByRole('button', { name: 'Starten' }).click()
  await now.getByRole('button', { name: 'Pause' }).click()
  await now.getByRole('button', { name: 'Fortsetzen' }).waitFor()
  const entries = await api('/time-entries')
  assert.equal(entries.length, 1)
  assert.ok(entries[0].ended_at, 'Zeiteintrag ist abgeschlossen')
})

test('GitHub-Issue als Aufgabe mit Projekt und Ressourcen anlegen', async () => {
  const issue = {
    title: 'Smoke-Issue',
    url: 'https://github.com/example/kairo/issues/7',
    repo: 'example/kairo',
    number: 7,
    labels: ['bug'],
    updated_at: new Date().toISOString(),
    task_id: null,
  }
  const project = await api('/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'Smoke-GitHub-Projekt' }),
  })

  // Die GitHub-Abfrage bleibt unabhängig von gh-CLI und Netzwerk; der Import läuft gegen das echte Backend.
  await page.route(/\/api\/github\/issues$/, (route) => route.fulfill({ json: [issue] }))
  try {
    await page.goto(`${base}/tasks`)
    await page.getByRole('button', { name: /^Ansicht/ }).click()
    await page.getByRole('button', { name: 'GitHub-Issues' }).click()
    const dialog = page.getByRole('dialog', { name: 'GitHub-Issues' })
    await dialog.getByText('Smoke-Issue').waitFor()
    await dialog.getByLabel('Projekt für neue Aufgaben').selectOption(project.id)

    const imported = page.waitForResponse(
      (r) => r.url().endsWith('/api/github/issues/import') && r.request().method() === 'POST',
    )
    await dialog.getByRole('button', { name: 'Als Aufgabe' }).click()
    const response = await imported
    assert.equal(response.status(), 201, await response.text())
    const task = await response.json()
    assert.equal(task.title, issue.title)
    assert.equal(task.project_id, project.id)

    const resource = (await api(`/resources?task_id=${task.id}`)).find(
      (r) => r.target === issue.url,
    )
    assert.ok(resource, 'Issue-URL ist als Ressourcen-Link gespeichert')
    await dialog.getByRole('button', { name: 'Zur Aufgabe' }).waitFor()
  } finally {
    await page.unroute(/\/api\/github\/issues$/)
  }
})

test('Termin verschieben', async () => {
  const day = new Date().toLocaleDateString('sv')
  const at = (h) => new Date(`${day}T${h}:00`).toISOString()
  const ev = await api('/calendar/events', {
    method: 'POST',
    body: JSON.stringify({ title: 'Smoke-Termin', start_at: at('10:00'), end_at: at('11:00') }),
  })
  await page.addInitScript(() => localStorage.setItem('kairo-cal-view', 'timeGridDay'))
  await page.goto(`${base}/calendar`)
  // Steht der WebSocket, lädt der Kalender neu und ersetzt die Termin-Elemente; erst danach ziehen.
  await page.waitForLoadState('networkidle')
  const event = page.locator('.fc-event', { hasText: 'Smoke-Termin' })
  await event.scrollIntoViewIfNeeded()
  const box = await event.boundingBox()
  const slot = await page.locator('.fc-timegrid-slot').first().boundingBox()
  // Zwei Slots tiefer ziehen; FullCalendar braucht mehrere Mausbewegungen.
  await page.mouse.move(box.x + box.width / 2, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + 10 + 2 * slot.height, { steps: 10 })
  await page.mouse.up()
  await page.waitForResponse(
    (r) => r.url().includes(`/calendar/events/${ev.id}`) && r.request().method() !== 'GET',
  )
  const moved = (await api(`/calendar/events/${ev.id}`)).start_at
  assert.ok(new Date(moved) > new Date(ev.start_at), `verschoben: ${ev.start_at} → ${moved}`)
})

test('Gewohnheit: Menge zählt bis zum Ziel, Tag aussetzen', async () => {
  const day = new Date().toLocaleDateString('sv')
  const h = await api('/habits', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Smoke-Wasser',
      frequency_type: 'DAILY',
      target_value: 2,
      unit: 'Gläser',
    }),
  })
  await page.goto(`${base}/habits`)
  const row = page.locator('.hd-row', { hasText: 'Smoke-Wasser' })
  await row.locator('.hd-pick').click()
  const panel = page.locator('.hab-aside')
  await panel.getByRole('button', { name: 'Mehr' }).click()
  await panel.locator('.hd-qring', { hasText: '1' }).waitFor()
  await row.locator('.hw-c.today.part').waitFor() // 1 von 2: Teilring, noch offen
  await panel.getByRole('button', { name: 'Mehr' }).click()
  await panel.locator('.hd-qring.full').waitFor()
  await row.locator('.hw-c.today.done').waitFor()
  const cs = await api(`/habits/${h.id}/completions`)
  assert.deepEqual(
    cs.map((c) => [c.date, c.value]),
    [[day, 2]],
  )

  // Zurück auf 0 und aussetzen: dann ist heute im Raster ausgesetzt.
  await panel.getByRole('button', { name: 'Weniger' }).click()
  await panel.getByRole('button', { name: 'Weniger' }).click()
  await panel.getByRole('button', { name: 'Heute aussetzen' }).click()
  await row.locator('.hw-c.today.pause').waitFor()
  const ps = await api('/habits/pauses')
  assert.ok(ps.some((p) => p.habit_id === h.id && p.start_date === day && p.end_date === day))
  await api(`/habits/${h.id}`, { method: 'DELETE' })
})

test('Gewohnheit mit Uhrzeit im Kalender abhaken', async () => {
  const day = new Date().toLocaleDateString('sv')
  const idx = (new Date().getDay() + 6) % 7
  await page.goto(`${base}/habits`)
  await page.getByRole('button', { name: 'Neue Gewohnheit' }).click()
  await page.getByLabel('Name').fill('Smoke-Gewohnheit')
  await page.getByRole('button', { name: 'Bestimmte Tage' }).click()
  // Montag ist vorausgewählt; heute dazunehmen, damit sie im Tageskalender erscheint.
  if (idx > 0)
    await page.getByRole('group', { name: 'Wochentage' }).getByRole('button').nth(idx).click()
  await page.getByLabel('Uhrzeit', { exact: true }).fill('10:00')
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click()
  await page.locator('.hd-row', { hasText: 'Smoke-Gewohnheit' }).waitFor()
  const h = (await api('/habits')).find((x) => x.name === 'Smoke-Gewohnheit')
  assert.equal(h.frequency_type, 'SPECIFIC_WEEKDAYS')
  assert.equal(h.preferred_time, '10:00')

  // Die Tagesansicht ist aus „Termin verschieben“ noch gespeichert.
  await page.goto(`${base}/calendar`)
  await page.waitForLoadState('networkidle')
  const block = page.locator('.fc-event.kt-habit', { hasText: 'Smoke-Gewohnheit' })
  await block.scrollIntoViewIfNeeded()
  // Wartefunktion vor dem Klick registrieren, sonst kann die schnelle POST-Antwort verpasst werden.
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes(`/habits/${h.id}/completions`) && r.request().method() === 'POST',
    ),
    block.click(),
  ])
  const done = await api(`/habits/${h.id}/completions?from=${day}&to=${day}`)
  assert.equal(done.length, 1)
})

test('Notiz speichern', async () => {
  await page.goto(`${base}/notes`)
  await page.getByRole('button', { name: 'Neue Notiz', exact: true }).click()
  await page.getByLabel('Name der neuen Notiz').fill('Smoke')
  await page.keyboard.press('Enter')
  const editor = page.locator('.cm-content')
  await editor.click()
  await page.keyboard.type('Hallo aus dem Smoke-Test')
  await page.keyboard.press('ControlOrMeta+s')
  await page.waitForResponse(
    (r) => r.url().includes('/api/notes/Smoke.md') && r.request().method() === 'PUT',
  )
  assert.match(
    readFileSync(join(env.KAIRO_NOTES_DIR, 'Smoke.md'), 'utf8'),
    /Hallo aus dem Smoke-Test/,
  )
})

// Ziel mit Bild anlegen: das Bild landet im Notizordner unter Ziele/, die Karte zeigt es.
test('Ziel mit Bild anlegen', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  )
  await page.goto(`${base}/goals`)
  await page.getByRole('button', { name: /Neues Ziel/ }).click()
  await page.getByLabel('Ziel', { exact: true }).fill('Smoke-Ziel')
  await page.getByLabel('Warum?').fill('Weil es geht')
  await page
    .getByLabel('Bild')
    .setInputFiles({ name: 'bild.png', mimeType: 'image/png', buffer: png })
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click()
  await page.locator('.gl-card', { hasText: 'Smoke-Ziel' }).locator('img').waitFor()
  const [g] = (await api('/goals')).filter((x) => x.title === 'Smoke-Ziel')
  assert.equal(g.why, 'Weil es geht')
  assert.match(g.image_path, /^Ziele\/.+\.png$/)
  assert.ok(existsSync(join(env.KAIRO_NOTES_DIR, g.image_path)))
})

// Die geführte Ansicht bleibt der Standard; geschrieben wird wie in einer Markdown-Datei: ohne Kasten,
// Punkte als Liste in einem Feld, Formatierung landet unverändert in der Datei.
test('Journal: Schreibansicht ohne Rahmen, Markdown bleibt erhalten', async () => {
  const day = new Date().toLocaleDateString('sv')
  await page.goto(`${base}/journal`)
  assert.equal(
    await page.getByRole('button', { name: 'Schreiben' }).getAttribute('aria-pressed'),
    'true',
    'die geführte Ansicht ist der Standard',
  )

  const answer = page.getByLabel('Was lief gut?')
  const style = await answer.evaluate((el) => {
    const css = getComputedStyle(el)
    return { border: css.borderTopWidth, background: css.backgroundColor }
  })
  assert.equal(style.border, '0px', 'das Feld ist nicht als Karte umrandet')
  assert.equal(style.background, 'rgba(0, 0, 0, 0)')

  // Auch im Fokus bleibt es Text: kein Rahmen, keine Box, und die Linie ist gerade.
  await answer.click()
  const focused = await answer.evaluate((el) => {
    const css = getComputedStyle(el)
    return { outline: css.outlineStyle, radius: css.borderRadius, line: css.boxShadow }
  })
  assert.equal(focused.outline, 'none', 'kein Fokusrahmen um das Feld')
  assert.equal(focused.radius, '0px', 'die Linie hat keine runden Enden')
  assert.match(focused.line, /inset/, 'die Linie liegt innen und verschiebt nichts')

  const saved = page.waitForResponse(
    (r) => r.url().includes(`/api/notes/Journal/${day}.md`) && r.request().method() === 'PUT',
  )
  await answer.fill('Heute lief **Markdown**.')
  await page.getByLabel('Was ist morgen wichtig?').fill('- Erster Punkt\n- Zweiter Punkt')
  await page.locator('.je-saved').waitFor()
  await saved
  const md = readFileSync(join(env.KAIRO_NOTES_DIR, 'Journal', `${day}.md`), 'utf8')
  assert.match(md, /## Was lief gut\?\n\nHeute lief \*\*Markdown\*\*\./)
  assert.match(md, /## Was ist morgen wichtig\?\n\n- Erster Punkt\n- Zweiter Punkt/)

  // Lesen zeigt alle drei Fragen, auch die noch leeren.
  await answer.fill('Frisch getippt')
  await page.getByRole('button', { name: 'Lesen' }).click()
  const read = page.locator('.je-read')
  for (const question of ['Was lief gut?', 'Was lerne ich daraus?', 'Was ist morgen wichtig?'])
    await read.getByRole('heading', { name: question, exact: true }).waitFor()

  // Lesen -> Markdown zeigt den frisch getippten Stand, nicht den alten und kein leeres Feld.
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  const markdownField = page.getByRole('textbox', {
    name: 'Freies Markdown für den gesamten Eintrag',
  })
  assert.match(await markdownField.inputValue(), /Frisch getippt/)
})

test('Journal: Markdown für den ganzen Eintrag', async () => {
  const day = new Date().toLocaleDateString('sv')
  const markdown = [
    `# Journal ${day}`,
    '',
    '## Was lief gut?',
    '',
    'Heute lief **Markdown**.',
    '',
    '## Eigene Gedanken',
    '',
    'Ein freier Absatz.',
    '',
    '- Erster Punkt',
    '- Zweiter Punkt',
  ].join('\n')

  await page.goto(`${base}/journal`)
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  const editor = page.getByRole('textbox', { name: 'Freies Markdown für den gesamten Eintrag' })
  await editor.waitFor()
  const style = await editor.evaluate((el) => {
    const css = getComputedStyle(el)
    return { border: css.borderTopWidth, background: css.backgroundColor }
  })
  assert.equal(style.border, '0px', 'der Markdown-Editor ist nicht als Karte umrandet')
  assert.equal(style.background, 'rgba(0, 0, 0, 0)')

  const saved = page.waitForResponse(
    (r) => r.url().includes(`/api/notes/Journal/${day}.md`) && r.request().method() === 'PUT',
  )
  await editor.fill(markdown)
  await page.locator('.je-saved').waitFor()
  await saved
  assert.equal(readFileSync(join(env.KAIRO_NOTES_DIR, 'Journal', `${day}.md`), 'utf8'), markdown)

  await page.getByRole('button', { name: 'Lesen' }).click()
  await page.getByText('Ein freier Absatz.').waitFor()
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  assert.equal(await editor.inputValue(), markdown, 'Formatierung bleibt nach dem Lesen erhalten')
})

test('Journal speichern', async () => {
  await page.goto(`${base}/journal`)
  await page.getByLabel('Was lief gut?').fill('Smoke grün')
  await page.getByLabel('Was ist morgen wichtig?').fill('Weiter so')
  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/notes/Journal/') && r.request().method() === 'PUT',
  )
  await page.locator('.je-saved').waitFor()
  await saved
  const d = new Date()
  const file = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.md`
  const md = readFileSync(join(env.KAIRO_NOTES_DIR, 'Journal', file), 'utf8')
  assert.match(
    md,
    /## Was lief gut\?\n\nSmoke grün\n\n## Was lerne ich daraus\?\n\n## Was ist morgen wichtig\?\n\nWeiter so\n/,
  )
})

// Kein Textverlust: Der Wechsel schreibt den offenen Eintrag, und geöffnete Felder sind sofort aufgeklappt.
test('Journal: Autosave beim Verlassen und beim Eintragswechsel', async () => {
  const journalDir = join(env.KAIRO_NOTES_DIR, 'Journal')
  mkdirSync(journalDir, { recursive: true })
  const dateOf = (offset) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return d.toLocaleDateString('sv')
  }
  const two = dateOf(-2)
  const three = dateOf(-3)
  writeFileSync(
    join(journalDir, `${two}.md`),
    `# Journal ${two}\n\n## Was lief gut?\n\nZeile eins\nZeile zwei\nZeile drei\n`,
  )
  writeFileSync(
    join(journalDir, `${three}.md`),
    `# Journal ${three}\n\n## Was lief gut?\n\nAnderer Tag\n`,
  )

  // Verlassen: Ein Klick auf die Navigation wechselt die Ansicht ohne Neuladen der Seite.
  await page.goto(`${base}/journal`)
  await page.getByLabel('Was lief gut?').fill('Kein Verlust beim Verlassen')
  const leaving = page.waitForResponse(
    (r) => r.url().includes('/api/notes/Journal/') && r.request().method() === 'PUT',
  )
  await page
    .locator('.sidebar')
    .getByRole('link', { name: /^Aufgaben/ })
    .click()
  await leaving
  await page.waitForURL(/\/tasks$/)
  assert.match(
    readFileSync(join(journalDir, `${dateOf(0)}.md`), 'utf8'),
    /Kein Verlust beim Verlassen/,
  )

  // Aufschlagen: drei Zeilen stehen sofort vollständig da, nicht abgeschnitten.
  await page.goto(`${base}/journal`)
  await page.locator(`.jr-heat-cell[data-date="${two}"]`).click()
  const area = page.locator(`.jr-entry[data-date="${two}"] .je-area`).first()
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel)
    return el && el.scrollHeight <= el.clientHeight + 1
  }, `.jr-entry[data-date="${two}"] .je-area`)

  // Umblättern: Erst wird die alte Seite geschrieben, dann die neue aufgeschlagen.
  await area.fill('Wechsel eins\nWechsel zwei')
  const saving = page.waitForResponse(
    (r) => r.url().includes(`/api/notes/Journal/${two}.md`) && r.request().method() === 'PUT',
  )
  await page.getByRole('button', { name: 'Vorherige Seite' }).click()
  await saving
  await page.locator(`.jr-entry[data-date="${three}"]`).waitFor()
  await page.getByRole('button', { name: 'Nächste Seite' }).click()
  await page.waitForFunction(
    (d) => [...document.querySelectorAll('.jr-entry')].map((e) => e.dataset.date).join() === d,
    two,
  )
  assert.equal(
    await page.locator(`.jr-entry[data-date="${two}"] .je-area`).first().inputValue(),
    'Wechsel eins\nWechsel zwei',
  )
})

// Die Punktreihe öffnet den passenden Tag; ein Tab-Stopp, Pfeiltasten wandern tageweise.
test('Journal: Heatmap öffnet Einträge', async () => {
  const day = (offset) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return d.toLocaleDateString('sv')
  }
  const two = day(-2)
  await page.goto(`${base}/journal`)
  const heat = page.locator('.jr-heat')
  await heat.waitFor()
  assert.equal(await heat.getAttribute('role'), 'group')
  assert.match(await heat.getAttribute('aria-label'), /Eintr(ag|äge) in den letzten 6 Wochen$/)
  await page.getByText('Tag mit Eintrag').waitFor()
  assert.equal(await page.locator('.jr-heat-cell').count(), 42)
  assert.equal(await page.locator('.jr-heat-cell[tabindex="0"]').count(), 1)

  // Ein Tag mit Eintrag schlägt genau diese Seite auf.
  const cell = page.locator(`.jr-heat-cell[data-date="${two}"]`)
  assert.match(await cell.getAttribute('class'), /\bon\b/)
  await cell.click()
  await page.waitForFunction(
    (d) => [...document.querySelectorAll('.jr-entry')].map((e) => e.dataset.date).join() === d,
    two,
  )
  await page.locator(`.jr-entry[data-date="${two}"] .je-area`).first().waitFor()

  // Pfeiltasten verschieben den Fokus um einen Tag.
  await cell.focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-date')),
    day(-3),
  )
  await page.keyboard.press('ArrowRight')
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-date')),
    day(-2),
  )

  // Ein leerer Tag öffnet den Nachtragen-Dialog mit diesem Datum.
  const empty = day(-40)
  await page.locator(`.jr-heat-cell[data-date="${empty}"]`).click()
  const dialog = page.getByRole('dialog', { name: 'Eintrag nachtragen' })
  await dialog.waitFor()
  assert.equal(await dialog.getByLabel('Datum').inputValue(), empty)
  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
})

test('Journal: blättern und durchsuchen', async () => {
  const day = (offset) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return d.toLocaleDateString('sv')
  }
  // Nach dem Umblättern liegt genau eine Seite aufgeschlagen.
  const shown = (d) =>
    page.waitForFunction(
      (d) => [...document.querySelectorAll('.jr-entry')].map((e) => e.dataset.date).join() === d,
      d,
    )
  await page.goto(`${base}/journal`)
  await shown(day(0))

  // Heute ist die letzte Seite; davor liegen die älteren Tage in Reihenfolge.
  await page.getByRole('button', { name: 'Vorherige Seite' }).click()
  await shown(day(-2))
  await page.keyboard.press('ArrowLeft')
  await shown(day(-3))
  await page.keyboard.press('ArrowRight')
  await shown(day(-2))

  // Suche nach dem Text eines Eintrags; das Buch hat nur noch diese Seite und heute.
  await page.getByRole('button', { name: 'Einträge durchsuchen' }).click() // eingeklappt als Lupe
  const search = page.getByRole('searchbox', { name: 'Einträge durchsuchen' })
  await search.fill('Wechsel eins')
  await shown(day(-2))
  assert.ok(await page.getByRole('button', { name: 'Vorherige Seite' }).isDisabled())
  await search.fill('gibt es nicht')
  await page.getByText('Keine Treffer für „gibt es nicht“.').waitFor()
  await shown(day(0))
})

test('Start zeigt das gestrige Journal-Vorhaben mit direktem Link', async () => {
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const date = yesterday.toLocaleDateString('sv')
  const dir = join(env.KAIRO_NOTES_DIR, 'Journal')
  mkdirSync(dir, { recursive: true })
  await page.goto(`${base}/today`)
  assert.equal(
    await page.locator('.st-journal').count(),
    0,
    'ohne Eintrag von gestern bleibt der Block verborgen',
  )

  writeFileSync(
    join(dir, `${date}.md`),
    `# Journal ${date}\n\n## Was ist morgen wichtig?\n\nMorgen Abgabe vorbereiten.\n`,
  )
  await page.reload()
  const reminder = page.locator('.st-journal')
  await reminder.getByText('Morgen Abgabe vorbereiten.').waitFor()
  await reminder.click()
  const point = page.locator('.jr-entry .je-points-text').first()
  await point.waitFor()
  assert.equal(await point.inputValue(), 'Morgen Abgabe vorbereiten.')
})

test('Journal-Vorhaben als Aufgaben übernehmen', async () => {
  const date = new Date().toLocaleDateString('sv')
  mkdirSync(join(env.KAIRO_NOTES_DIR, 'Journal'), { recursive: true })
  writeFileSync(
    join(env.KAIRO_NOTES_DIR, 'Journal', `${date}.md`),
    [
      `# Journal ${date}`,
      '',
      '## Was ist morgen wichtig?',
      '',
      'Abgabe einreichen. Kapitel lesen',
      '- Sport machen',
      '',
    ].join('\n'),
  )

  await page.goto(`${base}/journal`)
  await page.locator('.jr-today .je-points-text').first().waitFor()
  await page.getByRole('button', { name: 'Als Aufgaben übernehmen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Als Aufgaben übernehmen' })
  const candidates = dialog.locator('.je-task-candidate')
  await candidates.nth(1).locator('input[type="text"]').fill('Kapitel 7 lesen')
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/journal/${date}/tasks`) &&
      response.request().method() === 'POST',
  )
  await dialog.getByRole('button', { name: 'Aufgaben anlegen' }).click()
  const response = await created
  assert.equal(response.status(), 201, await response.text())

  await page.getByText('2 Aufgaben übernommen').waitFor()
  const imported = (await api('/tasks')).filter((task) => task.source_journal_date === date)
  assert.deepEqual(imported.map((task) => task.title).sort(), [
    'Abgabe einreichen. Kapitel lesen',
    'Kapitel 7 lesen',
  ])
  const expectedDue = new Date(`${date}T12:00:00`)
  expectedDue.setDate(expectedDue.getDate() + 1)
  for (const task of imported) {
    assert.equal(
      new Date(task.due_at).toLocaleDateString('sv'),
      expectedDue.toLocaleDateString('sv'),
    )
  }

  // Dedup: ein bereits importierter Titel wird nicht doppelt angelegt.
  const retry = await api(`/journal/${date}/tasks`, {
    method: 'POST',
    body: JSON.stringify({ titles: ['Abgabe einreichen. Kapitel lesen'] }),
  })
  assert.equal(retry.task_count, 2)
  assert.equal((await api('/tasks')).filter((task) => task.source_journal_date === date).length, 2)

  // Seitenleiste: offene Journal-Aufgaben stehen dort mit Checkbox und lassen sich direkt abhaken.
  const sideTask = page.locator('.jr-open-item', { hasText: 'Kapitel 7 lesen' })
  await sideTask.waitFor()
  await sideTask.getByRole('checkbox').click()
  await sideTask.waitFor({ state: 'detached' })
  assert.equal(
    (await api('/tasks')).find((task) => task.title === 'Kapitel 7 lesen').status,
    'COMPLETED',
  )
})

test('Journal: Rückblick listet erledigte Aufgaben auf', async () => {
  const today = new Date().toLocaleDateString('sv')
  for (let i = 1; i <= 8; i++) {
    const task = await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({ title: `Rückblick ${i}`, planned_date: today }),
    })
    await api(`/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'COMPLETED' }),
    })
  }
  await page.goto(`${base}/journal`)
  const recap = page.locator('.jr-recap')
  await recap.waitFor()
  assert.match(await recap.innerText(), /Erledigt[\s\S]*Rückblick/)
})

test('Journal: „Alle Aufgaben“ filtert nach Journal', async () => {
  await page.goto(`${base}/journal`)
  const open = await api('/tasks')
  const expected = open.filter(
    (task) => task.source_journal_date && !['COMPLETED', 'CANCELLED'].includes(task.status),
  )
  assert.ok(expected.length, 'mindestens eine offene Journal-Aufgabe')
  await page.locator('.jr-open-all').click()
  await page.waitForURL(/\/tasks\?filter=journal$/)
  const tab = page.getByRole('tab', { name: /Aus Journal/ })
  await tab.waitFor()
  assert.equal(await tab.getAttribute('aria-selected'), 'true')
  assert.match(await tab.innerText(), new RegExp(`\\b${expected.length}\\b`))
  assert.equal(await page.locator('.task-row').count(), expected.length)
  await page.locator('.task-row', { hasText: 'Abgabe einreichen. Kapitel lesen' }).waitFor()
})

test('Journal am Handy: Seite vor den offenen Aufgaben und kein Überlauf', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  try {
    await page.goto(`${base}/journal`)
    await page.locator('.jr-open-box').waitFor()
    const box = await page.evaluate(() => {
      const rect = (sel) => document.querySelector(sel)?.getBoundingClientRect()
      return {
        tops: ['.jr-today', '.jr-open-box'].map((sel) => rect(sel)?.top ?? -1),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    assert.ok(
      box.tops.every((top, i) => i === 0 || top > box.tops[i - 1]),
      `Reihenfolge: ${box.tops}`,
    )
    assert.ok(box.overflow <= 1, `kein Überlauf: ${box.overflow}px`)
  } finally {
    await page.setViewportSize({ width: 1400, height: 900 })
  }
})

test('Journal: verpassten Tag nachtragen', async () => {
  const dir = join(env.KAIRO_NOTES_DIR, 'Journal')
  const day = (offset) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return d.toLocaleDateString('sv')
  }
  const date = day(-4)
  const empty = day(-5)
  assert.ok(!existsSync(join(dir, `${date}.md`)))

  await page.goto(`${base}/journal`)
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Eintrag nachtragen' })
  await dialog.getByLabel('Datum').fill(date)
  await dialog.getByRole('button', { name: 'Öffnen' }).click()

  const entry = page.locator(`.jr-entry[data-date="${date}"]`)
  const area = entry.locator('.je-area').first()
  await area.waitFor()
  const saved = page.waitForResponse(
    (r) => r.url().includes(`/api/notes/Journal/${date}.md`) && r.request().method() === 'PUT',
  )
  await area.fill('Nachgetragen')
  await entry.locator('.je-saved').waitFor()
  await saved
  assert.match(readFileSync(join(dir, `${date}.md`), 'utf8'), /Nachgetragen/)
  // Mit Datei bleibt die Seite beim Weiterblättern im Buch.
  await page.getByRole('button', { name: 'Nächste Seite' }).click()
  await entry.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Vorherige Seite' }).click()
  await entry.waitFor()

  // Leerer Entwurf: keine Datei, und beim Weiterblättern verschwindet die Seite wieder.
  await page.getByRole('button', { name: 'Nachtragen', exact: true }).click()
  await dialog.getByLabel('Datum').fill(empty)
  await dialog.getByRole('button', { name: 'Öffnen' }).click()
  const draft = page.locator(`.jr-entry[data-date="${empty}"]`)
  await draft.locator('.je-area').first().waitFor()
  assert.ok(!existsSync(join(dir, `${empty}.md`)))
  await page.getByRole('button', { name: 'Nächste Seite' }).click()
  await draft.waitFor({ state: 'detached' })
  // Der Entwurf ist keine Seite mehr: Der nachgetragene Tag ist jetzt die erste.
  await page.locator(`.jr-entry[data-date="${date}"]`).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Vorherige Seite' }).isDisabled())
  assert.ok(!existsSync(join(dir, `${empty}.md`)))
})

test('Lernkarte bewerten', async () => {
  mkdirSync(env.KAIRO_NOTES_DIR, { recursive: true })
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Karten.md'), '- Smoke-Frage :: Smoke-Antwort\n')
  await page.goto(`${base}/cards`)
  // Eine direkt angelegte Karte in neuem Fach; gelernt wird nur das Fach der Notizkarte.
  await page.locator('.kb-top').getByRole('button', { name: 'Hinzufügen' }).click()
  const dlg = page.getByRole('dialog', { name: 'Karten hinzufügen' })
  await dlg.getByLabel('Fach', { exact: true }).fill('Smoke-Fach')
  await dlg.getByLabel('Vorderseite', { exact: true }).fill('Eigene Frage')
  await dlg.getByLabel('Rückseite', { exact: true }).fill('Eigene Antwort')
  await dlg.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await dlg.getByText('1 Karte hinzugefügt').waitFor()
  await dlg.getByRole('button', { name: 'Fertig' }).click()
  await page.getByRole('tab', { name: 'Smoke-Fach' }).waitFor()
  await page.getByRole('tab', { name: 'Allgemein' }).click()
  await page.getByRole('button', { name: '1 lernen' }).click()
  await page.getByText('Smoke-Frage').waitFor()
  await page.keyboard.press('Space')
  await page.getByText('Smoke-Antwort').waitFor()
  const reviewed = page.waitForResponse(
    (r) => r.url().includes('/review') && r.request().method() === 'POST',
  )
  await page.keyboard.press('3')
  await reviewed
  await page.getByText('Runde geschafft').waitFor()
  // Rückgängig holt die Karte zurück und löscht die Bewertung; dann noch einmal bewerten.
  const undone = page.waitForResponse((r) => r.url().endsWith('/api/cards/undo'))
  await page.keyboard.press('z')
  await undone
  await page.getByText('Smoke-Antwort').waitFor()
  assert.equal((await api('/cards/log')).length, 0)
  await page.keyboard.press('3')
  await page.getByText('Runde geschafft').waitFor()
  const due = await api('/cards/due')
  assert.deepEqual(
    due.map((c) => [c.deck, c.question]),
    [['Smoke-Fach', 'Eigene Frage']],
  )
})

// Rechteck auf PDF und Bild zeichnen und speichern; die Datei auf der Platte muss sich ändern.
test('PDF und Bild bezeichnen', async () => {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.addPage([400, 300])
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Blatt.pdf'), await doc.save())
  const png = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 })
    c.getContext('2d').fillRect(0, 0, 10, 10)
    return c.toDataURL('image/png').split(',')[1]
  })
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Bild.png'), Buffer.from(png, 'base64'))

  for (const name of ['Blatt.pdf', 'Bild.png']) {
    const before = readFileSync(join(env.KAIRO_NOTES_DIR, name))
    await page.goto(`${base}/notes`)
    await page.getByRole('treeitem', { name, exact: true }).click()
    await page.getByRole('button', { name: 'Rechteck' }).click()
    const box = await page.locator('.fe-page').first().boundingBox()
    await page.mouse.move(box.x + 40, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x + 140, box.y + 120, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.press('ControlOrMeta+s')
    await page.waitForResponse(
      (r) => r.url().includes(`/api/files/${name}`) && r.request().method() === 'PUT',
    )
    assert.notDeepEqual(readFileSync(join(env.KAIRO_NOTES_DIR, name)), before, name)
  }
})

// PDF-Text markieren; Textbox setzen, verschieben, per Doppelklick bearbeiten, rückgängig.
test('PDF-Text markieren und Textbox bearbeiten', async () => {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const leaf = doc.addPage([400, 300])
  leaf.drawText('Markierbarer Satz', { x: 40, y: 240, size: 18 })
  leaf.drawText('Kurz', { x: 40, y: 200, size: 18 })
  leaf.drawText('Dritte lange Zeile zum Testen', { x: 40, y: 160, size: 18 })
  leaf.drawText('Letzte Zeile', { x: 40, y: 120, size: 18 })
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Text.pdf'), await doc.save())
  await page.goto(`${base}/notes`)
  await page.getByRole('treeitem', { name: 'Text.pdf', exact: true }).click()

  const word = await page.locator('.textLayer span', { hasText: 'Markierbarer' }).boundingBox()
  await page.mouse.move(word.x + 1, word.y + word.height / 2)
  await page.mouse.down()
  await page.mouse.move(word.x + word.width - 1, word.y + word.height / 2, { steps: 10 })
  await page.mouse.up()
  assert.match(await page.evaluate(() => String(getSelection())), /Markierbar/)

  // Ziehen in die Lücken zwischen den Zeilen darf nicht bis ans Seitenende springen.
  const span = (t) => page.locator('.textLayer span', { hasText: t }).boundingBox()
  const [l1, l2, l3, l4] = [
    await span('Markierbarer'),
    await span('Kurz'),
    await span('Dritte'),
    await span('Letzte'),
  ]
  const drag = async (from, to) => {
    await page.evaluate(() => getSelection().removeAllRanges())
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 25 })
    const during = await page.evaluate(() => String(getSelection()))
    await page.mouse.up()
    return [during, await page.evaluate(() => String(getSelection()))]
  }
  const gap = (a, b) => (a.y + a.height + b.y) / 2
  for (const s of await drag([l1.x + 1, l1.y + l1.height / 2], [l1.x + 60, gap(l2, l3)])) {
    assert.match(s, /Ku/, `abwärts: ${JSON.stringify(s)}`)
    assert.doesNotMatch(s, /Letzte/, `abwärts: ${JSON.stringify(s)}`)
  }
  for (const s of await drag(
    [l1.x + 1, l1.y + l1.height / 2],
    [l2.x + 250, l2.y + l2.height / 2],
  )) {
    assert.doesNotMatch(s, /Letzte/, `hinter kurzer Zeile: ${JSON.stringify(s)}`)
  }
  for (const s of await drag([l4.x + 80, l4.y + l4.height / 2], [l4.x + 60, gap(l2, l3)])) {
    assert.match(s, /lange Zeile/, `aufwärts: ${JSON.stringify(s)}`)
    assert.doesNotMatch(s, /Markierbarer/, `aufwärts: ${JSON.stringify(s)}`)
  }

  await page.getByRole('button', { name: 'Text', exact: true }).click()
  const sheet = await page.locator('.fe-page').first().boundingBox()
  await page.mouse.click(sheet.x + 80, sheet.y + 200)
  await page.keyboard.type('Kasten')
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')

  const text = page.locator('.fe-ink text')
  const before = await text.boundingBox()
  const mid = [before.x + before.width / 2, before.y + before.height / 2]
  await page.mouse.move(...mid)
  await page.mouse.down()
  await page.mouse.move(mid[0] + 100, mid[1], { steps: 5 })
  await page.mouse.up()
  const moved = await text.boundingBox()
  assert.ok(Math.abs(moved.x - before.x - 100) < 3, `verschoben um ${moved.x - before.x}`)
  assert.ok((await page.locator('.sel .box').boundingBox()).width > 20)

  await page.mouse.dblclick(mid[0] + 100, mid[1])
  await page.locator('.fe-ta').fill('Neu')
  await page.keyboard.press('Escape')
  assert.equal((await text.textContent()).trim(), 'Neu')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  assert.equal((await text.textContent()).trim(), 'Kasten')
  assert.ok(Math.abs((await text.boundingBox()).x - before.x) < 3)
})

// Ordner samt Unterordner hochladen; versteckte und fremde Dateien bleiben draußen, Code lässt sich ansehen.
test('Ordner hinzufügen', async () => {
  const src = join(mkdtempSync(join(tmpdir(), 'kairo-e2e-up-')), 'Mappe')
  mkdirSync(join(src, 'Unter'), { recursive: true })
  writeFileSync(join(src, 'Liste.md'), '# Liste')
  writeFileSync(join(src, 'Unter', 'Tief.md'), '# Tief')
  writeFileSync(join(src, '.DS_Store'), '')
  writeFileSync(join(src, 'Text.txt'), '')
  writeFileSync(join(src, 'Unter', 'Makefile.Others'), 'all: baum\n\tg++ -o baum baum.cpp\n')
  await page.goto(`${base}/notes`)
  await page.locator('input[webkitdirectory]').setInputFiles(src)
  await page.getByRole('treeitem', { name: 'Tief', exact: true }).waitFor()
  assert.equal(
    readFileSync(join(env.KAIRO_NOTES_DIR, 'Mappe', 'Unter', 'Tief.md'), 'utf8'),
    '# Tief',
  )
  assert.equal(readFileSync(join(env.KAIRO_NOTES_DIR, 'Mappe', 'Liste.md'), 'utf8'), '# Liste')
  assert.ok(!existsSync(join(env.KAIRO_NOTES_DIR, 'Mappe', 'Text.txt')))
  await page.getByRole('treeitem', { name: 'Makefile.Others', exact: true }).click()
  await page.locator('.cv .cm-content', { hasText: 'g++ -o baum baum.cpp' }).waitFor()
})

// Zeichnung anlegen, Autosave abwarten, in einer Notiz einbetten und per Klick öffnen.
test('Zeichnung', async () => {
  await page.goto(`${base}/notes`)
  await page.getByRole('button', { name: 'Neue Zeichnung', exact: true }).click()
  await page.getByLabel('Name der neuen Zeichnung').fill('Skizze')
  await page.keyboard.press('Enter')
  const canvas = page.locator('.dw canvas.interactive')
  await canvas.waitFor()
  const box = await canvas.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.press('r')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 100, { steps: 5 })
  await page.mouse.up()
  await page.waitForResponse(
    (r) => r.url().includes('/api/files/Skizze.excalidraw') && r.request().method() === 'PUT',
  )
  assert.match(
    readFileSync(join(env.KAIRO_NOTES_DIR, 'Skizze.excalidraw'), 'utf8'),
    /"type": "rectangle"/,
  )

  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Mit Zeichnung.md'), '# Plan\n\n![](Skizze.excalidraw)\n')
  await page.goto(`${base}/notes`)
  await page.getByRole('treeitem', { name: 'Mit Zeichnung', exact: true }).click()
  await page.getByTitle('preview', { exact: true }).click() // Vorschau ist standardmäßig aus
  const img = page.locator('img[data-drawing="Skizze.excalidraw"][src^="blob:"]')
  await img.click()
  await page.locator('.ed-doc .dw canvas.interactive').waitFor()
  await page.locator('.ed-note .md-editor-preview').waitFor() // geteilt: rechts bleibt die Notiz sichtbar
  assert.equal(
    await page.locator('.medium-zoom-overlay').count(),
    0,
    'kein Bild-Zoom über der Zeichnung',
  )

  // Ohne Teilung wechseln Knopf und ⌘J zwischen Zeichnung und Notiz.
  await page.getByRole('button', { name: 'Geteilte Ansicht' }).click()
  const drawing = page.locator('.ed-doc .dw canvas.interactive')
  const note = page.locator('.ed-note .md-editor-preview')
  await note.waitFor() // der Knopf sitzt im Notizfenster, also bleibt die Notiz
  assert.equal(await drawing.isVisible(), false)
  await page.keyboard.press('ControlOrMeta+j')
  await drawing.waitFor()
  assert.equal(await note.isVisible(), false)
  await page.getByRole('button', { name: 'Zu „Mit Zeichnung“ wechseln' }).click()
  await note.waitFor()
  await page.getByRole('button', { name: 'Zu „Skizze“ wechseln' }).click()
  await drawing.waitFor()

  // Formel: M öffnet den Dialog mit Vorschau, ⌘↵ fügt ein und speichert.
  const dbox = await drawing.boundingBox()
  await page.mouse.click(dbox.x + 40, dbox.y + dbox.height - 80)
  await page.keyboard.press('m')
  await page.getByRole('textbox', { name: 'Formel (LaTeX)' }).fill('\\frac{a}{b}')
  await page.locator('.dw-texprev svg').waitFor()
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.waitForResponse(
    (r) => r.url().includes('/api/files/Skizze.excalidraw') && r.request().method() === 'PUT',
  )
  assert.match(
    readFileSync(join(env.KAIRO_NOTES_DIR, 'Skizze.excalidraw'), 'utf8'),
    /"latex": "\\\\frac\{a\}\{b\}"/,
  )

  // ⌘K öffnet auch in der Zeichnung Kairos Suche, nicht Excalidraws Link-Dialog.
  await page.mouse.click(dbox.x + 40, dbox.y + 40)
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('dialog', { name: 'Suche' }).waitFor()
  assert.equal(await page.locator('.excalidraw .ElementLinkDialog').count(), 0)
  await page.keyboard.press('Escape')
})

test('⌘K: Gewohnheit öffnen, zuletzt geöffnet, Ansicht wechseln', async () => {
  await page.goto(`${base}/today`)
  const h = await api('/habits', {
    method: 'POST',
    body: JSON.stringify({ name: 'Smoke-Lesen', frequency_type: 'DAILY' }),
  })
  const dlg = page.getByRole('dialog', { name: 'Suche' })
  await page.keyboard.press('ControlOrMeta+k')
  await dlg.getByRole('option', { name: 'Kalender' }).waitFor() // ohne Eingabe: Ansichten
  await dlg.getByRole('combobox').fill('Smoke-Lesen')
  await dlg.getByRole('option', { name: 'Smoke-Lesen', exact: true }).click()
  await page.waitForURL(/\/habits\?habit=/)
  await page.locator('.hab-aside', { hasText: 'Smoke-Lesen' }).waitFor()

  await page.keyboard.press('ControlOrMeta+k')
  assert.equal((await dlg.locator('.sp-group').first().textContent()).trim(), 'Zuletzt')
  assert.equal(
    (await dlg.getByRole('option').first().locator('.sp-t').textContent()).trim(),
    'Smoke-Lesen',
  )
  await dlg.getByRole('combobox').fill('kalend')
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/calendar/)
  await api(`/habits/${h.id}`, { method: 'DELETE' })
})

test('Sprache umschalten', async () => {
  await page.goto(`${base}/settings`)
  await page.getByRole('button', { name: 'English' }).click()
  await page.getByRole('link', { name: 'Tasks' }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  await page.getByRole('button', { name: 'Deutsch' }).click()
  await page.getByRole('link', { name: 'Aufgaben' }).waitFor()
})

// Einstellungen gelten auf allen Geräten: ein zweiter Browser (eigener localStorage) übernimmt Theme und Farbstimmung.
test('Einstellungen auf allen Geräten', async () => {
  // Der PUT ist entprellt; erst wenn der Server den Stand hat, darf das zweite Gerät ihn holen.
  async function waitPrefs(want) {
    for (let i = 0; i < 50; i++) {
      const p = await page.evaluate(async () => await (await fetch('/api/prefs')).json())
      if (Object.entries(want).every(([k, v]) => p[k] === v)) return
      await page.waitForTimeout(100)
    }
    throw new Error(`Einstellungen nicht übernommen: ${JSON.stringify(want)}`)
  }
  await page.goto(`${base}/settings`)
  await page.getByRole('button', { name: 'Darstellung' }).click()
  await page.getByRole('radio', { name: /Hell/ }).click()
  await page.getByRole('radio', { name: 'Carbonfox' }).click()
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.theme === 'light' &&
      document.documentElement.dataset.palette === 'carbonfox',
  )
  await waitPrefs({ theme: 'light', palette: 'carbonfox' })
  const themeColors = () =>
    page
      .locator('meta[name="theme-color"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('content')))
  assert.deepEqual(await themeColors(), ['#f4f4f4', '#f4f4f4']) // Statusleiste folgt der Farbstimmung
  const other = await browser.newContext({ locale: 'de-DE' })
  await other.addInitScript(skipTour)
  try {
    const p2 = await other.newPage()
    await p2.goto(`${base}/today`)
    await p2.waitForFunction(
      () =>
        document.documentElement.dataset.theme === 'light' &&
        document.documentElement.dataset.palette === 'carbonfox',
      null,
      { timeout: 5000 },
    )
  } finally {
    await other.close()
  }
  await page.getByRole('radio', { name: /Dunkel/ }).click()
  await page.getByRole('radio', { name: 'Kanagawa Dragon' }).click()
  await waitPrefs({ theme: 'dark', palette: 'dragon' })
  assert.deepEqual(await themeColors(), ['#181616', '#181616'])
})

// Handy (390×844): Tab-Leiste und „Neu“-Knopf liegen fest über dem Inhalt und dürfen nichts verdecken.
test('Handy: Fälligkeit sichtbar, Aufgabendetails über der Tab-Leiste', async () => {
  const due = new Date(Date.now() + 2 * 86400e3)
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Handy-Aufgabe', due_at: due.toISOString() }),
  })
  const tomorrow = new Date(Date.now() + 86400e3).toLocaleDateString('sv')
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Handy-Wiederholung',
      planned_date: tomorrow,
      recurrence_rule: 'FREQ=WEEKLY;INTERVAL=1',
    }),
  })
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Handy-ohne-Datum', estimated_minutes: 20 }),
  })
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'de-DE',
  })
  await ctx.addInitScript(skipTour)
  const m = await ctx.newPage()
  try {
    await m.goto(`${base}/tasks`)
    const row = m.locator('.task-row', { hasText: 'Handy-Aufgabe' })
    await row.waitFor()
    // Eingabefeld ist eingeklappt, bis „Neu“ es öffnet; leer verlassen klappt es wieder ein.
    const quick = m.getByRole('combobox', { name: 'Neue Aufgabe hinzufügen' })
    assert.ok(!(await quick.isVisible()), 'Eingabefeld eingeklappt')
    await m.locator('.fab').click()
    await quick.waitFor()
    assert.ok(await quick.evaluate((el) => el === document.activeElement), 'Eingabefeld hat Fokus')
    await quick.blur()
    await quick.waitFor({ state: 'hidden' })
    assert.ok(await row.locator('.due').isVisible(), 'Fälligkeit in der Zeile')
    // Metazeile beginnt bündig unter dem Titel, auch mit ↻ oder ohne Datum.
    for (const [title, meta] of [
      ['Handy-Aufgabe', '.due'],
      ['Handy-Wiederholung', '.due'],
      ['Handy-ohne-Datum', '.dur'],
    ]) {
      const r = m.locator('.task-row', { hasText: title })
      const tx = (await r.locator('.row-title').boundingBox()).x
      const mx = (await r.locator(meta).boundingBox()).x
      assert.ok(Math.abs(tx - mx) < 1, `${title}: Titel bei ${tx}, ${meta} bei ${mx}`)
    }
    await row.locator('.row-title').click()
    const del = m.locator('.task-aside').getByRole('button', { name: 'Löschen' })
    await del.scrollIntoViewIfNeeded()
    const box = await del.boundingBox()
    const tabTop = (await m.locator('.tabbar').boundingBox()).y
    assert.ok(
      box.y + box.height <= tabTop,
      `Löschen endet bei ${box.y + box.height}, Tab-Leiste beginnt bei ${tabTop}`,
    )
    // Kein anderes Element (z. B. der „Neu“-Knopf) liegt über dem Knopf.
    const onTop = await del.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
    assert.ok(onTop, 'Löschen ist klickbar')
  } finally {
    await ctx.close()
  }
})

// Rundgang: startet beim ersten Besuch, führt durch die Ansichten und kommt danach nicht wieder.
test('Rundgang: erster Start, durchklicken, merkt sich Ende', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' })
  try {
    const p = await ctx.newPage()
    await p.goto(`${base}/today`)
    const tour = p.locator('.tour')
    await tour.waitFor()
    // Willkommen im Vollbild, dann in den Spotlight-Teil
    await tour.getByRole('button', { name: 'Rundgang starten' }).click()
    await p.waitForURL('**/today')
    await tour.getByRole('button', { name: 'Weiter' }).click()
    await p.waitForURL('**/tasks')
    assert.ok(await p.locator('.tour-spot').isVisible(), 'Navigationspunkt ist hervorgehoben')
    for (let i = 0; i < 5; i++) await tour.getByRole('button', { name: 'Weiter' }).click()
    await tour.getByRole('button', { name: 'Los geht’s' }).click()
    await tour.waitFor({ state: 'detached' })
    await p.reload()
    await p.waitForSelector('.sidebar')
    assert.equal(await p.locator('.tour').count(), 0, 'kein zweiter Rundgang')
  } finally {
    await ctx.close()
  }
})

// Abhaken: der Haken sitzt sofort, die Zeile klappt erst nach der Antwort weg. Die Antwort wird verzögert,
// damit „sofort“ prüfbar ist.
const slowComplete = (ms = 400) =>
  page.route('**/api/tasks/*/complete', async (route) => {
    await new Promise((r) => setTimeout(r, ms))
    await route.continue()
  })

test('Abhaken: Haken sofort, Zeile klappt weg, Rückgängig bringt sie genau einmal zurück', async () => {
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title: 'Abhak-Probe' }) })
  await page.goto(`${base}/tasks`)
  const row = page.locator('.task-row', { hasText: 'Abhak-Probe' })
  await row.waitFor()
  await slowComplete()
  await row.getByRole('checkbox').click()
  assert.equal(await row.getByRole('checkbox').getAttribute('aria-checked'), 'true')
  await row.waitFor({ state: 'detached' })
  await page.unroute('**/api/tasks/*/complete')
  await page.locator('#toasts').getByRole('button', { name: 'Rückgängig' }).click()
  await row.waitFor()
  await page.waitForTimeout(600)
  assert.equal(await row.count(), 1)
})

test('Abhaken: Doppelklick schickt nur eine Statusänderung', async () => {
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title: 'Doppel-Probe' }) })
  await page.goto(`${base}/tasks`)
  const row = page.locator('.task-row', { hasText: 'Doppel-Probe' })
  await row.waitFor()
  let calls = 0
  const count = (req) => req.url().endsWith('/complete') && calls++
  page.on('request', count)
  await slowComplete()
  await row.getByRole('checkbox').dblclick()
  await row.waitFor({ state: 'detached' })
  await page.unroute('**/api/tasks/*/complete')
  page.off('request', count)
  assert.equal(calls, 1)
})

test('Abhaken: Server-Fehler stellt die Zeile wieder her', async () => {
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title: 'Fehler-Probe' }) })
  await page.goto(`${base}/tasks`)
  const row = page.locator('.task-row', { hasText: 'Fehler-Probe' })
  await row.waitFor()
  await page.route('**/api/tasks/*/complete', (route) => route.fulfill({ status: 500, body: '{}' }))
  await row.getByRole('checkbox').click()
  await page.waitForTimeout(1000)
  await page.unroute('**/api/tasks/*/complete')
  assert.equal(await row.count(), 1)
  assert.equal(await row.getByRole('checkbox').getAttribute('aria-checked'), 'false')
})

test('Heute: abgehakte Aufgabe wandert nach „Erledigt heute“', async () => {
  const today = new Date().toLocaleDateString('sv')
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Heute-Probe', planned_date: today }),
  })
  await page.goto(`${base}/today`)
  const row = page.locator('.st-row', { hasText: 'Heute-Probe' })
  await row.waitFor()
  await slowComplete()
  await row.getByRole('checkbox').click()
  assert.equal(await row.getByRole('checkbox').getAttribute('aria-checked'), 'true')
  await row.waitFor({ state: 'detached' })
  await page.unroute('**/api/tasks/*/complete')
  await page.locator('.st-done-section').waitFor()
})

test('Seitenwechsel: neue Seite blendet ein, alte ist sofort weg', async () => {
  await page.goto(`${base}/today`)
  await page.locator('main.content > *').first().waitFor()
  // Erst wenn die erste Seite fertig eingeblendet ist, misst der Test wirklich den Wechsel.
  await page.waitForFunction(() => !document.querySelector('main.content > .page-enter-active'))
  await page.locator('.sidebar a[href="/tasks"]').first().click()
  await page.waitForFunction(
    () => document.querySelector('main.content > .tk-view.page-enter-active'),
    null,
    { timeout: 2000, polling: 'raf' },
  )
  // Vue räumt die alte Seite binnen zwei Bildern ab; eine Ausblend-Animation hielte sie länger.
  const pages = await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              done(document.querySelector('main.content').children.length),
            ),
          ),
        ),
      ),
  )
  assert.equal(pages, 1)
})

test('Handy 375 px: kein waagrechtes Scrollen mit langen Titeln', async () => {
  const today = new Date().toLocaleDateString('sv')
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Sehrlangeswort'.repeat(9), planned_date: today }),
  })
  await page.setViewportSize({ width: 375, height: 812 })
  try {
    for (const route of ['today', 'tasks', 'projects', 'habits', 'notes', 'settings']) {
      await page.goto(`${base}/${route}`)
      await page.locator('main.content > *').first().waitFor()
      await page.waitForTimeout(400)
      const over = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth)
      assert.ok(over <= 0, `/${route}: ${over}px zu breit`)
    }
  } finally {
    await page.setViewportSize({ width: 1400, height: 900 })
  }
})

test('Reduzierte Bewegung: Abhaken ohne Übergänge', async () => {
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title: 'Ruhig-Probe' }) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    await page.goto(`${base}/tasks`)
    const cb = page.locator('.task-row', { hasText: 'Ruhig-Probe' }).getByRole('checkbox')
    await cb.waitFor()
    assert.equal(await cb.evaluate((e) => getComputedStyle(e).transitionDuration), '0s')
  } finally {
    await page.emulateMedia({ reducedMotion: null })
  }
})

test('Heute: das Kästchen füllt sich beim Abhaken sichtbar', async () => {
  const today = new Date().toLocaleDateString('sv')
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Füll-Probe', planned_date: today }),
  })
  await page.goto(`${base}/today`)
  const cb = page.locator('.st-row', { hasText: 'Füll-Probe' }).getByRole('checkbox')
  await cb.waitFor()
  await slowComplete(900)
  await cb.click()
  await page.waitForTimeout(400)
  const bg = await cb.evaluate((e) => getComputedStyle(e).backgroundColor)
  await cb.waitFor({ state: 'detached' })
  await page.unroute('**/api/tasks/*/complete')
  assert.notEqual(bg, 'rgba(0, 0, 0, 0)')
})

test('Journal: nach einem Server-Fehler lässt sich sofort erneut abhaken', async () => {
  await page.goto(`${base}/journal`)
  const item = page.locator('.jr-open-item', { hasText: 'Abgabe einreichen' })
  await item.waitFor()
  await page.route('**/api/tasks/*/complete', (route) => route.fulfill({ status: 500, body: '{}' }))
  await item.getByRole('checkbox').click()
  await page.waitForTimeout(200)
  await page.unroute('**/api/tasks/*/complete')
  await item.getByRole('checkbox').click()
  await item.waitFor({ state: 'detached', timeout: 4000 })
})

test('Handy: eine lange Zeile bleibt beim Abhaken ganz, bis sie wegklappt', async () => {
  const title = 'Eine ziemlich lange Aufgabe mit vielen Wörtern '.repeat(3).trim()
  await api('/tasks', { method: 'POST', body: JSON.stringify({ title }) })
  await page.setViewportSize({ width: 375, height: 812 })
  try {
    await page.goto(`${base}/tasks`)
    const row = page.locator('.task-row', { hasText: title })
    await row.waitFor()
    const before = (await row.boundingBox()).height
    await row.getByRole('checkbox').click()
    await page.waitForFunction(() => document.querySelector('.task-row.row-leave-active'))
    await page.waitForTimeout(120)
    const held = (await row.boundingBox()).height
    await row.waitFor({ state: 'detached' })
    assert.ok(held >= before - 2, `Zeile springt von ${before} auf ${held}px`)
  } finally {
    await page.setViewportSize({ width: 1400, height: 900 })
  }
})

test('Kalender: die Tageszahl-Markierung ist rund', async () => {
  await page.goto(`${base}/calendar`)
  await page.getByText('5 Tage', { exact: true }).click()
  const day = page.locator('.fc .kt-dh b').first()
  await day.waitFor({ timeout: 4000 })
  assert.equal(await day.evaluate((e) => getComputedStyle(e).borderRadius), '50%')
})

// Zweiter Server mit Anmeldung, eigener Ordner; startet beim ersten Bedarf.
const authBase = 'http://127.0.0.1:8814'
const account = { email: 'e2e@example.test', password: 'e2e-passwort-123' }
let authServer
async function startAuthServer() {
  if (authServer) return
  const own = mkdtempSync(join(tmpdir(), 'kairo-e2e-auth-'))
  authServer = spawn(
    process.env.KAIRO_BIN ?? new URL('../../backend/bin/kairo', import.meta.url).pathname,
    {
      env: {
        ...env,
        KAIRO_AUTH: 'true',
        KAIRO_PORT: '8814',
        KAIRO_DB_PATH: join(own, 'kairo.db'),
        KAIRO_TOKEN_PATH: join(own, 'token'),
        KAIRO_CONFIG_PATH: join(own, 'config.json'),
        KAIRO_NOTES_DIR: join(own, 'notes'),
      },
      stdio: 'inherit',
    },
  )
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${authBase}/api/health`)).ok) break
    } catch {
      /* startet noch */
    }
    if (i > 50) throw new Error('Backend mit Anmeldung startet nicht')
    await new Promise((r) => setTimeout(r, 100))
  }
  const res = await fetch(`${authBase}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  })
  assert.ok(res.ok, `register: ${res.status}`)
}
after(() => authServer?.kill())

async function logIn(p) {
  await p.locator('input[type=email]').fill(account.email)
  await p.locator('input[type=password]').fill(account.password)
  await p.getByRole('button', { name: 'Anmelden', exact: true }).click()
}

test('Erfassen: Link übersteht die Anmeldung, ohne Rundgang darüber', async () => {
  await startAuthServer()
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' })
  try {
    const p = await ctx.newPage()
    const text = 'Heizung & Bad #1 +2 100% über'
    await p.goto(`${authBase}/tasks?new=1&text=${encodeURIComponent(text)}`)
    await p.locator('input[type=email]').waitFor()
    assert.equal(new URL(p.url()).pathname, '/login')
    await logIn(p)
    const box = p.getByRole('combobox', { name: 'Neue Aufgabe hinzufügen' })
    await box.waitFor({ timeout: 5000 })
    await p.waitForURL('**/tasks', { timeout: 5000 })
    assert.equal(await box.inputValue(), text)
    assert.equal(await p.locator('.tour').count(), 0, 'Rundgang verdeckt das Feld nicht')
  } finally {
    await ctx.close()
  }
})

const quickBox = (p) => p.getByRole('combobox', { name: 'Neue Aufgabe hinzufügen' })
const ideaButton = (p) => p.getByRole('button', { name: 'Als Idee', exact: true })
const taskButton = (p) => p.getByRole('button', { name: 'Als Aufgabe' })
const capture = (text) => page.goto(`${base}/tasks?new=1&text=${encodeURIComponent(text)}`)
const ideas = async () => (await api('/notes/Ideen.md')).content
const times = (haystack, needle) => haystack.split(needle).length - 1
const tasksNamed = async (title) => (await api('/tasks')).filter((t) => t.title === title).length

test('Erfassen: Idee speichern, neueste oben, Anzeigen öffnet die Notiz', async () => {
  await capture('Idee eins')
  await ideaButton(page).click()
  const toast = page.locator('#toasts')
  await toast.getByText('Idee gespeichert').waitFor({ timeout: 5000 })
  assert.equal(await toast.getByRole('button', { name: 'Rückgängig' }).count(), 0)
  assert.equal(await quickBox(page).inputValue(), '')
  assert.match(await ideas(), /Idee eins/)
  assert.equal(await tasksNamed('Idee eins'), 0)
  await quickBox(page).fill('Idee zwei')
  await ideaButton(page).click()
  await page.waitForFunction(() => document.querySelector('[role=combobox]').value === '')
  assert.match(await ideas(), /Idee zwei\n- .* Idee eins/)
  await toast.getByRole('button', { name: 'Anzeigen' }).click()
  await page.waitForURL('**/notes**')
})

test('Erfassen: nur Kürzel geht als Idee, nicht als Aufgabe', async () => {
  await capture('@morgen !hoch') // ein unbekanntes #Wort bliebe Teil des Titels
  await ideaButton(page).waitFor({ timeout: 5000 })
  assert.ok(await ideaButton(page).isEnabled())
  assert.ok(await taskButton(page).isDisabled())
})

test('Erfassen: Aufgabe per Knopf, Doppeltipp speichert einmal', async () => {
  await capture('Knopf-Aufgabe')
  await taskButton(page).dblclick({ timeout: 5000 })
  await page.locator('.task-row', { hasText: 'Knopf-Aufgabe' }).first().waitFor()
  await page.waitForTimeout(400)
  assert.equal(await tasksNamed('Knopf-Aufgabe'), 1)
  await capture('Doppelt-Idee')
  await ideaButton(page).dblclick()
  await page.locator('#toasts').getByText('Idee gespeichert').waitFor()
  await page.waitForTimeout(400)
  assert.equal(times(await ideas(), 'Doppelt-Idee'), 1)
})

test('Erfassen: Server-Fehler behält den Text', async () => {
  await page.route('**/api/notes/Ideen.md', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 500, body: '{}' })
      : route.continue(),
  )
  try {
    await capture('Bleibt stehen')
    await ideaButton(page).click({ timeout: 5000 })
    await page.getByRole('alert').first().waitFor()
    assert.equal(await quickBox(page).inputValue(), 'Bleibt stehen')
  } finally {
    await page.unroute('**/api/notes/Ideen.md')
  }
})

test('Erfassen: mehrzeiliger Link und Weitertippen während des Speicherns', async () => {
  await capture('erste\nzweite')
  await ideaButton(page).waitFor({ timeout: 5000 })
  assert.equal(await quickBox(page).inputValue(), 'erste zweite')
  await page.route('**/api/notes/Ideen.md', async (route) => {
    if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 500))
    await route.continue()
  })
  try {
    await ideaButton(page).click()
    await quickBox(page).fill('schon der nächste')
    await page.locator('#toasts').getByText('Idee gespeichert').waitFor()
    assert.equal(await quickBox(page).inputValue(), 'schon der nächste')
  } finally {
    await page.unroute('**/api/notes/Ideen.md')
  }
})

test('Erfassen: abgelaufene Sitzung behält den Text bei beiden Knöpfen', async () => {
  await startAuthServer()
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-DE' })
  await ctx.addInitScript(skipTour)
  try {
    const p = await ctx.newPage()
    await p.goto(`${authBase}/tasks`)
    await logIn(p)
    for (const [button, text] of [
      [ideaButton, 'Später-Idee'],
      [taskButton, 'Später-Aufgabe'],
    ]) {
      await quickBox(p).waitFor({ timeout: 5000 })
      await p.waitForTimeout(700) // das Nachladen nach der Anmeldung abwarten (gebündelt, 100 ms)
      await ctx.clearCookies()
      await quickBox(p).fill(text)
      await p.waitForTimeout(500) // der Zeitvorschlag darf jetzt nicht abmelden
      assert.equal(new URL(p.url()).pathname, '/tasks')
      await button(p).click({ timeout: 5000 })
      await p.locator('input[type=email]').waitFor({ timeout: 5000 })
      await logIn(p)
      await p.waitForURL('**/tasks', { timeout: 5000 })
      await p.waitForFunction((v) => document.querySelector('[role=combobox]')?.value === v, text, {
        timeout: 5000,
      })
    }
  } finally {
    await ctx.close()
  }
})

test('Erfassen: Neuladen vor dem Tipp behält den Text, nach dem Speichern bleibt das Feld leer', async () => {
  await capture('Übersteht das Neuladen')
  await ideaButton(page).waitFor({ timeout: 5000 })
  await page.waitForURL((u) => !u.search, { timeout: 5000 })
  await page.setViewportSize({ width: 375, height: 812 }) // Handy: das Feld muss auch aufgeklappt sein
  try {
    await page.reload()
    await ideaButton(page).waitFor({ timeout: 5000 })
    assert.equal(await quickBox(page).inputValue(), 'Übersteht das Neuladen')
    await ideaButton(page).click()
    await page.locator('#toasts').getByText('Idee gespeichert').waitFor()
    await page.reload()
    // Leer ist das Feld am Handy eingeklappt, deshalb ohne Rolle gesucht.
    assert.equal(await page.locator('.tk-comp [role=combobox]').inputValue(), '')
  } finally {
    await page.setViewportSize({ width: 1400, height: 900 })
  }
})

test('Langsames Netz: Skeleton statt Leer-Anzeige, bei Fehler die Meldung', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  const slow = async (route) => {
    await gate
    await route.fulfill({ json: [] })
  }
  await page.route('**/api/goals*', slow)
  await page.goto(`${base}/goals`)
  await page.locator('.sk-wrap.gl-grid').waitFor()
  assert.equal(await page.locator('.gl-empty').count(), 0)
  assert.equal(await page.locator('.gl .count').count(), 0) // keine „0“, solange nichts da ist
  release()
  await page.locator('.gl-empty').waitFor()
  assert.equal(await page.locator('.sk-wrap').count(), 0)
  await page.unroute('**/api/goals*', slow)

  await page.route('**/api/goals*', (route) => route.abort())
  await page.goto(`${base}/goals`)
  await page.getByRole('alert').waitFor()
  assert.equal(await page.locator('.sk-wrap').count(), 0)
  await page.unroute('**/api/goals*')
})

test('Langsames Netz: Kalender-Platzhalter verschwinden mit den Daten', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  const slow = async (route) => {
    await gate
    await route.continue()
  }
  await page.route('**/api/tasks*', slow)
  await page.goto(`${base}/calendar`)
  await page.locator('.fc-event.kt-sk').first().waitFor()
  release()
  await page.locator('.fc-event.kt-sk').first().waitFor({ state: 'detached' })
  assert.equal(await page.locator('.fc-event.kt-sk').count(), 0)
  await page.unroute('**/api/tasks*', slow)
})

test('Lernseite: Ordner wählen, Themen aufnehmen, Unterlagen und Quiz', async () => {
  mkdirSync(join(env.KAIRO_NOTES_DIR, 'Lernfach'), { recursive: true })
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Lernfach', 'K1 Einführung.md'), 'Stoff')
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Lernfach', 'Musterprüfung.md'), 'Stoff')
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  for (let i = 0; i < 3; i++) doc.addPage()
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Lernfach', 'K2 Folien.pdf'), await doc.save())
  const exam = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  await api('/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'Lernfach', kind: 'MODULE', exam_date: exam }),
  })
  await page.goto(`${base}/study`)
  await page.locator('.page-head', { hasText: 'Lernfach' }).waitFor()
  const tab = page.getByRole('group', { name: 'Fach' }).getByRole('button', { name: 'Lernfach' })
  if (await tab.count()) await tab.click()
  await page
    .locator('.sv-set label', { hasText: 'Stoff' })
    .locator('select')
    .selectOption('Lernfach')
  await page.getByRole('button', { name: 'Aufnehmen: K1 Einführung.md' }).click()
  await page.locator('.sv-open', { hasText: 'K1 Einführung' }).waitFor()
  assert.ok(!(await api('/tasks')).some((t) => t.title.startsWith('Lernen:')))
  // Ein Thema öffnet direkt seine Datei, das Symbol dort führt zum Quiz.
  await page.getByRole('button', { name: 'Aufnehmen: K2 Folien.pdf' }).click()
  await page.locator('.sv-open', { hasText: 'K2 Folien' }).click()
  await page.waitForFunction(() => document.querySelector('.fe-page canvas')?.width > 300)
  assert.equal(await page.locator('.fe-page').count(), 3)
  const panel = page.locator('#nt-pane')
  await page.locator('.ed-doc').getByRole('button', { name: 'Quiz', exact: true }).click()
  await panel.getByRole('heading', { name: 'K2 Folien' }).waitFor()
  assert.equal(await page.locator('.fe-page').count(), 3) // die Datei bleibt daneben offen
  // Ohne API-Key: Quiz öffnet sich, Erstellen fehlt.
  await page.goto(`${base}/study`)
  if (await tab.count()) await tab.click()
  await page.getByRole('link', { name: 'Quiz: K1 Einführung' }).click()
  await panel.getByRole('heading', { name: 'K1 Einführung' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Überblick und Quiz erstellen' }).count(), 0)

  // Mit Inhalt, wie Jarvis ihn speichert: Quiz machen und Fragen als Lernkarten übernehmen.
  const q = (n) => ({
    question: `Lernfrage ${n}`,
    correct: `Stimmt ${n}`,
    wrong: ['Falsch A', 'Falsch B', 'Falsch C'],
    explanation: `Grund ${n}`,
  })
  const db = new DatabaseSync(env.KAIRO_DB_PATH)
  db.prepare("UPDATE study_topics SET content = ? WHERE path LIKE 'Lernfach/K%'").run(
    JSON.stringify({ summary: 'S', overview: 'Das große Ganze', questions: [q(1), q(2), q(3)] }),
  )
  db.close()
  const module = (await api('/projects')).find((p) => p.name === 'Lernfach')
  const topics = async () => (await api(`/study/${module.id}`)).topics
  const [k1, k2] = (await topics()).sort((a, b) => a.name.localeCompare(b.name))
  const require = (requires) =>
    api(`/study/topics/${k2.id}/requires`, { method: 'PUT', body: JSON.stringify({ requires }) })
  await require([k1.id])
  await page.reload()
  await page.getByRole('button', { name: 'Quiz starten' }).click()
  // Das Quiz ist eine eigene Seite, ohne die Datei daneben.
  await page.waitForURL(/\/study\?module=.+&quiz=/)
  await panel.waitFor({ state: 'detached' })
  // Die Fragen sind gemischt, die Antworten erst auf Knopfdruck zu sehen.
  const reveal = page.getByRole('button', { name: 'Antworten zeigen' })
  const nr = async () => (await page.locator('.st-q').innerText()).match(/Lernfrage (\d)/)[1]
  await reveal.waitFor()
  assert.equal(await page.locator('.st-option').count(), 0)
  const missed = await nr()
  await reveal.click()
  await page.locator('.st-option', { hasText: 'Falsch A' }).click()
  // Zum Überblick und zurück, dann neu laden: Es geht bei derselben Frage weiter.
  await page.goBack()
  await page.getByRole('button', { name: 'Quiz fortsetzen' }).click()
  await page.locator('.st-option.wrong').waitFor()
  await page.reload()
  await page.getByText('Frage 1 von 3').waitFor()
  await page.getByRole('button', { name: 'Nächste Frage' }).click()
  for (const n of [2, 3]) {
    await page.getByText(`Frage ${n} von 3`).waitFor()
    await reveal.click()
    await page.locator('.st-option', { hasText: `Stimmt ${await nr()}` }).click()
    await page.getByRole('button', { name: 'Nächste Frage' }).click()
  }
  // Die falsche Frage kommt noch einmal, für das Ergebnis zählt die erste Antwort.
  await page.getByText('Fehler wiederholen · noch 1').waitFor()
  assert.equal(await nr(), missed)
  await reveal.click()
  await page.locator('.st-option', { hasText: `Stimmt ${missed}` }).click()
  await page.getByRole('button', { name: 'Quiz beenden' }).click()
  await page.getByText('2 von 3 richtig').waitFor()
  await page.getByText(/Dran ist das Thema wieder/).waitFor()
  await page.reload() // das Ergebnis samt Fehlern bleibt stehen
  await page.getByText('2 von 3 richtig').waitFor()
  await page.getByText('Bestanden mit 66 %.').waitFor()
  // Das bestandene Quiz öffnet das Thema, das darauf aufbaut, und zeigt eine Frage daraus.
  await page.getByText('Stufe 2 von 4: Bestanden').waitFor()
  await page.locator('.st-unlocked').getByRole('link', { name: 'K2 Folien' }).waitFor()
  await page.getByText('Eine der nächsten Fragen, aus K2 Folien:').waitFor()
  await require([])
  assert.equal(await page.locator('.st-steps .right').count(), 2)
  assert.equal(await page.locator('.st-steps .wrong').count(), 1)
  await page.getByRole('button', { name: 'Als Lernkarte', exact: true }).click()
  await page.getByRole('button', { name: 'In den Lernkarten' }).waitFor()
  await page.getByRole('button', { name: 'Alle Fragen als Lernkarten (2)' }).click()
  await page
    .getByRole('button', { name: /Alle Fragen als Lernkarten/ })
    .waitFor({ state: 'detached' })
  const cards = (await api('/cards')).filter((c) => c.deck === 'Lernfach')
  assert.deepEqual(cards.map((c) => c.question).sort(), [
    'Lernfrage 1',
    'Lernfrage 2',
    'Lernfrage 3',
  ])
  await page.getByRole('link', { name: 'Nächstes Thema: K2 Folien' }).click()
  await panel.getByRole('heading', { name: 'K2 Folien' }).waitFor()
  await page.goto(`${base}/study`)
  if (await tab.count()) await tab.click()
  await page.getByText('1 von 2 Themen gelernt').waitFor()
  await page.getByRole('link', { name: 'Weiterlernen: K2 Folien' }).waitFor()
  await page.getByRole('link', { name: 'Lernkarten: 3 fällig, 0 von 3 sitzen' }).waitFor()
  // Kurze Runde: Ihre erste Frage steht schon auf der Startseite. Der Lernstand bleibt.
  const state = async () => (await topics()).map((x) => [x.due, x.last_score])
  const before = await state()
  await page.goto(`${base}/today`)
  const learn = page.locator('.st-study')
  await learn.getByText('K2 Folien').waitFor()
  const learnHref = await learn.getByRole('link', { name: 'Weiterlernen' }).getAttribute('href')
  assert.equal(new URL(learnHref, base).searchParams.get('open'), 'Lernfach/K2 Folien.pdf')
  const onStart = (await page.locator('.tq-q').innerText()).match(/Lernfrage (\d)/)[1]
  await page.locator('.st-option', { hasText: `Stimmt ${onStart}` }).click()
  await page.waitForURL(/round=1/)
  for (let round = 0; round < 2; round++) {
    for (const n of [1, 2, 3]) {
      await page.getByText(`Frage ${n} von 3`).waitFor()
      if (round || n > 1) {
        await reveal.click()
        await page.locator('.st-option', { hasText: `Stimmt ${await nr()}` }).click()
      } else assert.equal(await nr(), onStart)
      await page.getByRole('button', { name: /Nächste Frage|Quiz beenden/ }).click()
    }
    await page.getByText('3 von 3 richtig').waitFor()
    assert.equal(await page.getByText(/Bestanden|Ergebnis speichern/).count(), 0)
    if (!round) await page.getByRole('button', { name: 'Noch eine Runde' }).click()
  }
  assert.deepEqual(await state(), before)
  await page.locator('.st-back').click()
  // Das Quiz bleibt gespeichert und lässt sich wiederholen.
  await page.locator('.sv-open', { hasText: 'Quiz gespeichert' }).first().waitFor()
  await page.getByRole('link', { name: 'Quiz: K1 Einführung' }).click()
  await page.getByRole('button', { name: 'Quiz starten' }).click()
  await page.getByText('Frage 1 von 3').waitFor()
  await reveal.click()
  // Handy: Die Antworten passen in die Breite, der Link oben führt zurück zu den Themen.
  const size = page.viewportSize()
  await page.setViewportSize({ width: 375, height: 812 })
  const box = await page.locator('.st-option').first().boundingBox()
  assert.ok(box.x >= 0 && box.width > 300 && box.x + box.width <= 375, JSON.stringify(box))
  await page.locator('.st-back').click()
  await page.locator('.sv-open').first().waitFor()
  // Eine PDF, die hinter dem Überblick lud, passt sich beim Zurückgehen der Breite an.
  await page.goto(`${base}/notes?open=${encodeURIComponent('Lernfach/K2 Folien.pdf')}&quiz=1`)
  await panel.getByRole('heading', { name: 'K2 Folien' }).waitFor()
  await page.locator('.fe-page').nth(2).waitFor({ state: 'attached' })
  await page.evaluate(() => localStorage.removeItem('kairo-notes-views'))
  await panel.getByRole('button', { name: 'Zurück zur Datei' }).click()
  await page.waitForFunction(() => {
    const area = document.querySelector('.fe-scroll')?.clientWidth
    const w = document.querySelector('.fe-page')?.clientWidth
    return area > 0 && Math.abs(area - 48 - w) <= 1
  })
  await page.setViewportSize(size)

  // Langes Quiz: Nach der ersten Etappe kann man aufhören und macht später genau dort weiter.
  const db3 = new DatabaseSync(env.KAIRO_DB_PATH)
  db3
    .prepare('UPDATE study_topics SET content = ? WHERE id = ?')
    .run(
      JSON.stringify({ summary: 'S', overview: 'O', questions: [1, 2, 3, 4, 5, 6, 7, 8].map(q) }),
      k1.id,
    )
  db3.close()
  const k1Url = `${base}/notes?open=${encodeURIComponent(k1.path)}&quiz=1`
  await page.goto(k1Url)
  await page.getByRole('button', { name: 'Quiz starten' }).click()
  for (const n of [1, 2, 3, 4]) {
    await page.getByText(`Etappe 1 von 2 · Frage ${n} von 8`).waitFor()
    await reveal.click()
    await page.locator('.st-option', { hasText: `Stimmt ${await nr()}` }).click()
    await page.getByRole('button', { name: 'Nächste Frage' }).click()
  }
  await page.getByText('Etappe 1 von 2 geschafft').waitFor()
  await page.getByText('4 von 4 richtig').waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'Weiter mit Etappe 2' }).waitFor()
  await page.getByRole('link', { name: 'Später weitermachen' }).click()
  await page.locator('.sv-open').first().waitFor()
  await page.goto(k1Url)
  await page.getByRole('button', { name: 'Quiz fortsetzen' }).click()
  await page.getByText('Etappe 2 von 2 · Frage 5 von 8').waitFor()

  // Aufgabe zum Eintippen, ohne Jarvis: Mit der Musterlösung vergleichen und selbst bewerten.
  const db2 = new DatabaseSync(env.KAIRO_DB_PATH)
  db2.prepare("UPDATE study_topics SET content = ? WHERE path = 'Lernfach/K2 Folien.pdf'").run(
    JSON.stringify({
      summary: 'S',
      overview: 'O',
      questions: [{ question: 'Rechne 6 · 7', correct: '42', wrong: [], explanation: 'Weg' }],
    }),
  )
  db2.close()
  await page.goto(`${base}/notes?open=${encodeURIComponent('Lernfach/K2 Folien.pdf')}&quiz=1`)
  await page.getByRole('button', { name: 'Quiz starten' }).click()
  await page.getByLabel('Deine Lösung').fill('6 · 7 = 42')
  await page.reload() // die angefangene Lösung bleibt stehen
  assert.equal(await page.getByLabel('Deine Lösung').inputValue(), '6 · 7 = 42')
  await page.getByRole('button', { name: 'Lösung prüfen' }).click()
  await page.getByRole('heading', { name: 'Musterlösung' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Quiz beenden' }).count(), 0)
  await page.getByRole('button', { name: 'Ja, stimmt' }).click()
  await page.getByRole('button', { name: 'Quiz beenden' }).click()
  await page.getByText('1 von 1 richtig').waitFor()
})

test('Lernseite: Bildfrage deckt den Begriff auf der PDF-Seite ab', async () => {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const p = doc.addPage([400, 300])
  p.drawText('Binaerer Suchbaum', { x: 40, y: 260, size: 18 })
  p.drawRectangle({ x: 150, y: 170, width: 100, height: 36, borderWidth: 1 })
  p.drawText('Wurzel', { x: 176, y: 182, size: 16 })
  p.drawText('Blatt', { x: 80, y: 80, size: 16 })
  writeFileSync(join(env.KAIRO_NOTES_DIR, 'Lernfach', 'K2 Folien.pdf'), await doc.save())
  const q = (question, correct) => ({ question, correct, wrong: [], explanation: 'Grund', page: 1 })
  const db = new DatabaseSync(env.KAIRO_DB_PATH)
  const { id, project_id } = db
    .prepare("SELECT id, project_id FROM study_topics WHERE path = 'Lernfach/K2 Folien.pdf'")
    .get()
  db.prepare('UPDATE study_topics SET content = ? WHERE id = ?').run(
    JSON.stringify({
      summary: 'S',
      overview: 'O',
      questions: [q('Wie heisst der oberste Knoten?', 'Wurzel'), q('Was fehlt?', 'Gibtsnicht')],
    }),
    id,
  )
  db.close()
  await page.goto(`${base}/study?module=${project_id}&quiz=${id}`)
  // Die Fragen sind gemischt: eine zeigt die Seite, die andere findet ihren Begriff nicht und zeigt sie nie.
  for (let i = 0; i < 2; i++) {
    await page.getByText(`Aufgabe ${i + 1} von 2`).waitFor()
    if ((await page.locator('.st-q').innerText()).includes('oberste')) {
      await page.locator('.sf canvas').waitFor()
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
      await page.getByRole('textbox', { name: 'Deine Lösung' }).fill('wurzel')
      await page.getByRole('button', { name: 'Lösung prüfen' }).click()
      await page.getByText('Richtig.').waitFor()
    } else {
      await page.getByText('nicht als Text zu finden').waitFor()
      assert.equal(await page.locator('.sf canvas').isVisible(), false)
      await page.getByRole('button', { name: 'Weiß ich nicht' }).click()
    }
    await page.getByRole('button', { name: /Nächste Frage|Quiz beenden/ }).click()
  }
})

test('Fokus: Aufgabe abhaken und wieder öffnen, Seitenleisten links und rechts', async () => {
  const day = new Date().toLocaleDateString('sv')
  await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Fokus-Aufgabe', planned_date: day }),
  })
  const status = async () => (await api('/tasks')).find((t) => t.title === 'Fokus-Aufgabe').status
  const until = async (want) => {
    for (let i = 0; i < 30 && (await status()) !== want; i++)
      await new Promise((r) => setTimeout(r, 100))
    assert.equal(await status(), want)
  }
  await page.goto(`${base}/fokus`)
  await page.locator('.sidebar').waitFor() // die Navigation bleibt
  // die geparkte Leiste darf die Seite nicht zur Seite schieben können
  assert.equal(await page.$eval('.focus-page', (el) => ((el.scrollLeft = 200), el.scrollLeft)), 0)
  const box = page.getByRole('checkbox', { name: 'Fokus-Aufgabe erledigt' })
  await box.waitFor()
  const count = await page.locator('.focus-page .start-count').textContent()
  await box.click()
  await until('COMPLETED')
  // erst wenn die Liste neu geladen ist: davor schluckt der Doppelklick-Schutz den zweiten Klick
  await page.waitForFunction(
    (n) => document.querySelector('.focus-page .start-count')?.textContent !== n,
    count,
  )
  await box.click() // sofort wieder, noch innerhalb der Klicksperre
  await until('PLANNED')
  // die Ansicht lädt erst über das Live-Ereignis neu
  await page.getByRole('checkbox', { name: 'Fokus-Aufgabe erledigt', checked: false }).waitFor()
  await page.mouse.move(800, 300)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  // „Berge“ statt Meer: das Meer rechnet ohne Grafikkarte so langsam, dass Timer und Klicks hängen
  await page.getByRole('button', { name: 'Berge' }).click()
  await page.getByRole('switch', { name: 'Regen' }).click()
  assert.equal(await page.evaluate(() => localStorage.getItem('kairo-focus-landscape')), '1')
  // Maus weg von der Seitenleiste: sie geht von selbst, rechts bleibt nichts zu sehen
  await page.mouse.move(600, 300)
  await page.locator('.focus-side').waitFor({ state: 'hidden', timeout: 7000 })
  // an den rechten Rand fahren holt sie zurück
  await page.mouse.move(1380, 300)
  await page.locator('.focus-side').waitFor({ state: 'visible' })

  // Fingertipp: die Leiste bleibt, bis man neben sie tippt
  const touch = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true })
  await touch.addInitScript(skipTour)
  const phone = await touch.newPage()
  await phone.goto(`${base}/fokus`)
  await phone.getByRole('button', { name: /^(Anpassen|Customize)$/ }).tap()
  await phone.getByRole('button', { name: /^(Berge|Mountains)$/ }).tap()
  await phone.waitForTimeout(3600)
  assert.ok(await phone.locator('.focus-side').isVisible())
  await phone.touchscreen.tap(20, 30)
  await phone.locator('.focus-side').waitFor({ state: 'hidden' })
  await touch.close()
})

test('Fokus: am Meer bewegen sich die Wellen', async () => {
  await page.goto(`${base}/fokus`)
  const customize = page.getByRole('button', { name: 'Anpassen' })
  await customize.waitFor()
  await page.mouse.move(800, 300) // erst die Maus bewegen: nach 4 s Ruhe ist der Knopf unsichtbar
  await page.mouse.move(801, 300)
  await customize.click()
  await page.getByRole('button', { name: 'Meer' }).click()
  // Ausschnitt unten links im Wasser, ohne Karten
  const shot = () => page.screenshot({ clip: { x: 300, y: 700, width: 200, height: 80 } })
  await page.waitForTimeout(500)
  const first = await shot()
  await page.waitForTimeout(700)
  assert.ok(!first.equals(await shot()), 'das Wasser steht still')
  // Der Testbrowser rechnet ohne Grafikkarte: das Meer würde die folgenden Tests bremsen
  await page.getByRole('button', { name: 'Pyramide' }).click()
})

test('Fokus: Widgets verschieben, Größe ziehen, aus- und einblenden; Timer; YouTube-Link', async () => {
  await page.setViewportSize({ width: 803, height: 788 })
  await page.goto(`${base}/fokus`)
  await page.evaluate(() => {
    localStorage.removeItem('kairo-focus-cards')
    localStorage.setItem('kairo-sidebar', 'mini')
  })
  await page.reload()
  const card = (id) => page.locator(`.focus-card-${id}`)
  const rect = (l) => l.boundingBox()
  await page.getByRole('button', { name: 'Aufgabe verschieben' }).waitFor()
  await page.waitForTimeout(500)

  // Startplätze überdecken sich nicht
  const apart = async () => {
    const boxes = await Promise.all(
      ['clock', 'task', 'timer', 'today', 'study'].map((id) => rect(card(id))),
    )
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        assert.ok(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
          JSON.stringify([a, b]),
        )
  }
  // die große Uhr passt in ihr Widget
  const spill = () =>
    page.$$eval('.focus-card-clock .focus-card-body, .focus-timer', (els) =>
      els.map((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]),
    )
  const fits = [
    [0, 0],
    [0, 0],
  ]
  assert.deepEqual(await spill(), fits)
  await apart()
  await page.setViewportSize({ width: 1280, height: 720 }) // so groß wie das eigene Fenster
  await page.waitForTimeout(500)
  await apart()
  assert.deepEqual(await spill(), fits)
  await page.setViewportSize({ width: 803, height: 788 })
  await page.waitForTimeout(500)

  const drag = async (from, dx, dy) => {
    const b = await rect(from)
    await page.mouse.move(b.x + Math.min(40, b.width / 2), b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + dx, b.y + dy, { steps: 5 })
    await page.mouse.up()
  }
  const grip = page.getByRole('button', { name: 'Aufgabe verschieben' })
  const handle = page.getByRole('button', { name: 'Aufgabe Größe ändern' })
  const gapBelow = async () => {
    const [p, c] = [await rect(page.locator('.focus-page')), await rect(card('task'))]
    return Math.round(p.y + p.height - (c.y + c.height))
  }
  const sky = () => rect(page.locator('.focus-anchor').first())
  const before = await sky()
  // bis ganz nach unten, in kleinem und großem Fenster
  await drag(grip, 100, -200)
  await drag(grip, 100, 2000)
  assert.equal(await gapBelow(), 8)
  assert.deepEqual(await sky(), before) // die Landschaft bleibt stehen
  await page.setViewportSize({ width: 1430, height: 914 })
  await page.waitForTimeout(500)
  await drag(grip, 0, 2000)
  assert.equal(await gapBelow(), 8)

  // kleiner und größer ziehen, bleibt gemerkt
  await drag(grip, 0, -500)
  await drag(handle, -600, -600)
  const small = await rect(card('task'))
  assert.deepEqual([small.width, small.height], [220, 150])
  await drag(handle, 260, 200)
  const big = await rect(card('task'))
  assert.ok(big.width > 400 && big.height > 300, JSON.stringify(big))
  await page.reload()
  await grip.waitFor()
  await page.waitForTimeout(500)
  assert.deepEqual(await rect(card('task')), big)

  // nahe der Mitte rastet das Widget ein und zeigt die Hilfslinie; der Knopf zentriert ganz
  const off = async () => {
    const [p, c] = [await rect(page.locator('.focus-page')), await rect(card('task'))]
    return [p.x + p.width / 2 - (c.x + c.width / 2), p.y + p.height / 2 - (c.y + c.height / 2)]
  }
  await page.evaluate(() => localStorage.removeItem('kairo-focus-cards'))
  await page.reload()
  await grip.waitFor()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Aufgabe zentrieren' }).click()
  assert.deepEqual((await off()).map(Math.round), [0, 0])
  const g = await rect(grip)
  await page.mouse.move(g.x + 40, g.y + g.height / 2)
  await page.mouse.down()
  await page.mouse.move(g.x + 140, g.y + g.height / 2, { steps: 5 })
  await page.mouse.move(g.x + 46, g.y + g.height / 2, { steps: 5 }) // 6 px daneben
  assert.ok(await page.locator('.focus-guide-x').isVisible())
  assert.ok(Math.abs((await off())[0]) < 1, 'rastet in der Mitte ein')
  await page.mouse.up()
  assert.equal(await page.locator('.focus-guide').count(), 0)

  // jedes Widget einzeln weg und wieder da
  const customize = page.getByRole('button', { name: 'Anpassen' })
  await customize.waitFor()
  await page.mouse.move(800, 300) // erst die Maus bewegen: nach 4 s Ruhe ist der Knopf unsichtbar
  await page.mouse.move(801, 300)
  await customize.click()
  for (const [id, name] of [
    ['clock', 'Uhr'],
    ['task', 'Aufgabe'],
    ['timer', 'Timer'],
    ['today', 'Heute'],
    ['study', 'Lernen'],
  ]) {
    await page.getByRole('switch', { name }).click()
    await card(id).waitFor({ state: 'hidden' })
    await page.getByRole('switch', { name }).click()
    await card(id).waitFor()
  }
  await page.getByRole('button', { name: 'Anordnung zurücksetzen' }).click()
  assert.equal((await rect(card('task'))).width, 320)

  // Timer: läuft nach Neuladen weiter und meldet sich am Ende
  await page.evaluate(() => localStorage.setItem('kairo-focus-timer', String(Date.now() + 2500)))
  await page.reload()
  await page.getByRole('button', { name: 'Anhalten' }).waitFor()
  await page.getByText('Zeit ist um').waitFor({ timeout: 7000 })
  // danach steht die Pause bereit; eigene Zeiten bleiben gemerkt, zu große werden gedeckelt
  const pause = card('timer').getByRole('button', { name: 'Pause' })
  assert.equal(await pause.getAttribute('aria-pressed'), 'true')
  const minutes = card('timer').getByRole('textbox', { name: 'Minuten' })
  const hours = card('timer').getByRole('textbox', { name: 'Stunden' })
  const shown = async () => `${await hours.inputValue()}:${await minutes.inputValue()}`
  const type = async (field, value) => {
    await field.fill(value)
    await field.press('Tab')
  }
  assert.equal(await shown(), '00:05')
  await type(minutes, '90') // Minuten über 59 werden zu Stunden
  assert.equal(await shown(), '01:30')
  await type(minutes, '0')
  // erst die Stunden auf 0, dann die Minuten: der Zwischenstand bleibt stehen
  await hours.fill('0')
  await hours.press('Tab')
  await minutes.fill('45')
  await minutes.press('Tab')
  assert.equal(await shown(), '00:45')
  await minutes.fill('0') // null Minuten gibt es nicht
  await card('timer').getByRole('button', { name: 'Lernen' }).focus()
  assert.equal(await shown(), '00:45')
  await type(hours, '99') // Obergrenze zwölf Stunden
  assert.equal(await shown(), '12:00')
  await type(hours, '2')
  await page.reload()
  assert.equal(await shown(), '02:00')
  await card('timer').getByRole('button', { name: 'Los' }).click()
  assert.match(await card('timer').getByRole('timer').textContent(), /^(2:00:00|1:59:59)$/)
  await page.waitForTimeout(1100) // wer sofort anhält, hat noch nichts verbraucht: dann gleich die Felder
  await card('timer').getByRole('button', { name: 'Anhalten' }).click()
  // auch zwölf Stunden passen in das Widget, klein wie groß gezogen
  await card('timer').getByRole('button', { name: 'Zurücksetzen' }).click()
  await type(hours, '12')
  await card('timer').getByRole('button', { name: 'Los' }).click()
  const inside = async () => {
    const [c, t] = [await rect(card('timer')), await rect(card('timer').getByRole('timer'))]
    assert.ok(t.x >= c.x && t.x + t.width <= c.x + c.width, JSON.stringify([c, t]))
    assert.ok(t.y >= c.y && t.y + t.height <= c.y + c.height, JSON.stringify([c, t]))
  }
  await inside()
  await page.getByRole('button', { name: 'Timer Größe ändern' }).press('ArrowDown')
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown')
  await inside()
  await card('timer').getByRole('button', { name: 'Anhalten' }).click()
  await page.evaluate(() => {
    for (const k of ['', '-break', '-phase']) localStorage.removeItem(`kairo-focus-timer${k}`)
  })

  // YouTube: der Player bekommt nur die selbst gebaute Adresse (Netz wird abgefangen)
  await page.route('https://www.youtube-nocookie.com/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<p>Player</p><script>parent.postMessage(JSON.stringify({info:{playerState:1}}),"*")</script>',
    }),
  )
  await customize.waitFor()
  await page.mouse.move(800, 300) // erst die Maus bewegen: nach 4 s Ruhe ist der Knopf unsichtbar
  await page.mouse.move(801, 300)
  await customize.click()
  const field = page.getByRole('textbox', { name: 'YouTube-Link' })
  await field.fill('https://example.org/video')
  await field.press('Enter')
  await page.getByText('Das ist kein YouTube-Link.').waitFor()
  await field.fill('https://youtu.be/jfKfPfyJRdk')
  await field.press('Enter')
  const src = await page.locator('iframe[title="YouTube"]').getAttribute('src')
  assert.ok(src.startsWith('https://www.youtube-nocookie.com/embed/jfKfPfyJRdk?'), src)
  // Standard: nur Ton, der Player bleibt unsichtbar; Steuerung über die Leiste
  await page.locator('.focus-video-audio iframe').waitFor({ state: 'attached' })
  assert.equal(await page.locator('.focus-video-bg').count(), 0)
  assert.equal(await page.locator('.focus-card-video').count(), 0)
  assert.ok(src.includes('enablejsapi=1') && src.includes('controls=0'), src)
  // derselbe iframe bleibt durch alle Ansichten bestehen (sonst lädt YouTube neu und hält an)
  await page.locator('.focus-video iframe').evaluate((el) => (window.__player = el))
  const same = () =>
    page.evaluate(() => document.querySelector('.focus-video iframe') === window.__player)
  const bar = page.getByRole('group', { name: 'Video-Steuerung' })
  await bar.getByRole('button', { name: 'Anhalten' }).click()
  await bar.getByRole('button', { name: 'Fortsetzen' }).waitFor()
  await bar.getByRole('button', { name: 'Fortsetzen' }).click()
  await bar.getByRole('button', { name: 'Anhalten' }).waitFor()
  await bar.getByRole('button', { name: 'Hintergrund' }).click()
  await page.locator('.focus-video-bg iframe').waitFor()
  assert.ok(await same(), 'Hintergrund: derselbe iframe')
  await bar.getByRole('button', { name: 'Fenster' }).click()
  await page.locator('.focus-video-card iframe').waitFor()
  assert.equal(await page.locator('.focus-video-bg').count(), 0)
  const slot = await page.locator('.focus-video-slot').boundingBox()
  const vid = await page.locator('.focus-video-card').boundingBox()
  assert.ok(
    Math.abs(slot.x - vid.x) < 2 && Math.abs(slot.width - vid.width) < 2,
    JSON.stringify([slot, vid]),
  )
  assert.ok(await same(), 'Fenster: derselbe iframe')
  await bar.getByRole('button', { name: 'Nur Ton' }).click()
  await page.locator('.focus-video-audio iframe').waitFor({ state: 'attached' })
  assert.ok(await same(), 'Nur Ton: derselbe iframe')
  await bar.getByRole('button', { name: 'Video schließen' }).click()
  await page.locator('iframe').waitFor({ state: 'detached' })
  await page.evaluate(() => {
    localStorage.removeItem('kairo-focus-cards')
    localStorage.removeItem('kairo-sidebar')
  })
  await page.setViewportSize({ width: 1400, height: 900 })
})
