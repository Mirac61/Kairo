// Wo die Widgets der Fokus-Seite liegen, wie groß sie sind und welche weg sind. Bleibt gemerkt.
import { reactive, watch } from 'vue'
import { store } from '@/lib/storage'

export const CARDS = {
  clock: 'Uhr',
  task: 'Aufgabe',
  timer: 'Timer',
  today: 'Heute',
  study: 'Lernen',
} as const
export type CardId = keyof typeof CARDS | 'video'
export type Box = { x: number; y: number; w: number; h: number }
export type Room = { w: number; h: number }
type Card = { box: Box | null; hidden: boolean; z: number }

const KEY = 'kairo-focus-cards'
const IDS: CardId[] = ['clock', 'task', 'timer', 'today', 'study', 'video']
// Am Handy ist nur Platz für Uhr und Aufgabe, der Rest kommt auf Wunsch dazu.
const hiddenAtFirst = (id: CardId) =>
  !['clock', 'task', 'video'].includes(id) && matchMedia('(max-width: 760px)').matches

function load(): Record<CardId, Card> {
  let saved: Partial<Record<CardId, Partial<Card>>> = {}
  try {
    saved = JSON.parse(store.get(KEY) ?? '{}') ?? {}
  } catch {
    /* kaputter Eintrag: Startplätze */
  }
  return Object.fromEntries(
    IDS.map((id) => [id, { box: null, hidden: hiddenAtFirst(id), ...saved[id], z: 2 }]),
  ) as Record<CardId, Card>
}

export const cards = reactive(load())
watch(cards, () => store.set(KEY, JSON.stringify(cards)))

export function resetCards() {
  for (const id of IDS) {
    cards[id].box = null
    cards[id].hidden = hiddenAtFirst(id)
  }
}

export function toFront(id: CardId) {
  const top = Math.max(...IDS.map((i) => cards[i].z))
  if (cards[id].z < top || IDS.some((i) => i !== id && cards[i].z === top)) cards[id].z = top + 1
}

// Startplätze: Aufgabe und Heute unten nebeneinander, Timer und Lernen oben. Die Uhr steht im
// breiten Fenster rechts unter Sonne und Mond, im schmalen zwischen den Reihen, am Handy oben.
export function home(id: CardId, room: Room): Box {
  const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })
  switch (id) {
    case 'clock':
      if (room.w >= 1000)
        return at(688, Math.round(room.h * 0.34), Math.min(560, room.w - 704), 240)
      if (room.w >= 720) return at(16, 264, 656, room.h - 608)
      return at(16, 64, room.w - 32, 150)
    case 'task':
      return at(16, room.h - 336, 320, 320)
    case 'today':
      return at(352, room.h - 336, 320, 320)
    case 'timer':
      return at(16, 16, 320, 240)
    case 'study':
      return at(352, 16, 320, 180)
    case 'video':
      return at(room.w - 376, room.h - 328, 360, 240) // darunter die Video-Steuerung
  }
}
