import type { Task } from '@/api/client'

// Die API liefert completed_at, Task kennt es noch nicht.
export type DoneTask = Task & { completed_at: string | null }
