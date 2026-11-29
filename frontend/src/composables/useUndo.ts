import { reactive, ref } from 'vue'
import { deleteTask, taskAction, updateTask, type Task } from '@/api/client'
import { t } from '@/lib/i18n'

const TTL_MS = 8_000

// Ein Toast zugleich: ein neues Angebot ersetzt das alte. Der Zustand ist modulweit, App.vue zeigt ihn.
const pending = ref<{ text: string; revert: () => unknown; show?: () => unknown } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
// Aufgaben, deren Abhaken gerade läuft: der Haken sitzt sofort, ein zweiter Klick schickt nichts mehr.
const checking = reactive(new Set<string>())
export const isChecking = (id: string) => checking.has(id)

export function useUndo() {
  const dismiss = () => {
    clearTimeout(timer)
    pending.value = null
  }
  // revert macht die Aktion rückgängig und lädt die Ansicht neu (meist über deren run/guarded).
  // show (optional) springt zum Ergebnis, etwa zu einer neuen Aufgabe außerhalb des aktuellen Filters.
  function offer(text: string, revert: () => unknown, show?: () => unknown) {
    clearTimeout(timer)
    pending.value = { text, revert, show }
    timer = setTimeout(dismiss, TTL_MS)
  }
  function undo() {
    const p = pending.value
    dismiss()
    void p?.revert()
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
    checking.add(id)
    // Nach Erfolg noch kurz halten: die wegklappende Zeile behält so ihren Akzent bis zum Ende.
    const release = (ok: unknown) => setTimeout(() => checking.delete(id), ok === false ? 0 : 1000)
    void Promise.resolve(
      run(async () => {
        const res = await (status === 'COMPLETED'
          ? taskAction(id, 'complete')
          : updateTask(id, { status }))
        // Wiederkehrend: Rückgängig entfernt die neu angelegte Wiederholung und gibt der Task ihre Regel zurück.
        const next = (res as { next?: Task } | undefined)?.next
        offer(
          t(status === 'COMPLETED' ? '„{title}“ erledigt' : '„{title}“ abgebrochen', { title }),
          () =>
            run(async () => {
              checking.delete(id)
              if (next) await deleteTask(next.id, true)
              await updateTask(id, {
                status: prev,
                ...(next ? { recurrence_rule: recurrence_rule ?? '' } : {}),
              })
            }),
        )
      }),
    ).then(release, release)
  }
  return { pending, offer, undo, show, dismiss, setDone }
}
