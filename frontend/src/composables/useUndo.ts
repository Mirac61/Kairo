import { reactive, ref } from 'vue'
import { deleteTask, taskAction, updateTask, type Task } from '@/api/client'
import { t } from '@/lib/i18n'

const TTL_MS = 8_000

// Ein Toast zugleich: ein neues Angebot ersetzt das alte. Der Zustand ist modulweit, App.vue zeigt ihn.
const pending = ref<{ text: string; revert?: () => unknown; show?: () => unknown } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
// Aufgaben, deren Erledigen/Abbrechen gerade läuft: ein zweiter Klick schickt nichts, und beim Erledigen
// sitzt der Haken sofort.
const checking = reactive(new Map<string, 'COMPLETED' | 'CANCELLED'>())
const unlockTimers = new Map<string, ReturnType<typeof setTimeout>>()
export const isChecking = (id: string) => checking.get(id) === 'COMPLETED'
// So lange bleibt die Sperre nach Erfolg: deckt langsames Neuladen (VPN) und das Wegklappen ab.
const HOLD_MS = 5_000
function unlock(id: string) {
  clearTimeout(unlockTimers.get(id))
  checking.delete(id)
}
// Für @before-leave: das Wegklappen beginnt bei der echten Höhe der Zeile, auch wenn sie mehrzeilig ist.
export function keepRowHeight(el: Element) {
  const row = el as HTMLElement
  row.style.setProperty('--row-h', `${row.offsetHeight}px`)
}

export function useUndo() {
  const dismiss = () => {
    clearTimeout(timer)
    pending.value = null
  }
  // revert macht die Aktion rückgängig und lädt die Ansicht neu (meist über deren run/guarded).
  // show (optional) springt zum Ergebnis, etwa zu einer neuen Aufgabe außerhalb des aktuellen Filters.
  function offer(text: string, revert?: () => unknown, show?: () => unknown) {
    clearTimeout(timer)
    pending.value = { text, revert, show }
    timer = setTimeout(dismiss, TTL_MS)
  }
  function undo() {
    const p = pending.value
    dismiss()
    void p?.revert?.()
  }
  function show() {
    const p = pending.value
    dismiss()
    void p?.show?.()
  }
  // Task erledigen oder abbrechen; Rückgängig setzt den vorherigen Status per PATCH.
  // Ein laufender Timer ist dann beendet, daher PAUSED statt IN_PROGRESS.
  function setDone(
    task: Task,
    status: 'COMPLETED' | 'CANCELLED',
    run: (fn: () => Promise<unknown>) => unknown,
  ) {
    const { id, title, recurrence_rule } = task
    if (checking.has(id)) return
    const prev = task.status === 'IN_PROGRESS' ? 'PAUSED' : task.status
    clearTimeout(unlockTimers.get(id))
    checking.set(id, status)
    void run(async () => {
      let res: unknown
      try {
        res = await (status === 'COMPLETED'
          ? taskAction(id, 'complete')
          : updateTask(id, { status }))
      } catch (e) {
        unlock(id)
        throw e
      }
      unlockTimers.set(
        id,
        setTimeout(() => unlock(id), HOLD_MS),
      )
      // Wiederkehrend: Rückgängig entfernt die neu angelegte Wiederholung und gibt der Task ihre Regel zurück.
      const next = (res as { next?: Task } | undefined)?.next
      offer(
        t(status === 'COMPLETED' ? '„{title}“ erledigt' : '„{title}“ abgebrochen', { title }),
        () =>
          run(async () => {
            unlock(id)
            if (next) await deleteTask(next.id, true)
            await updateTask(id, {
              status: prev,
              ...(next ? { recurrence_rule: recurrence_rule ?? '' } : {}),
            })
          }),
      )
    })
  }
  // unlock: wer selbst wieder öffnet, gibt den sofort gesetzten Haken frei.
  return { pending, offer, undo, show, dismiss, setDone, unlock }
}
