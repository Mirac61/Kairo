// Eigenes Hintergrundbild der Fokus-Seite. Liegt als Datei in IndexedDB dieses Browsers (localStorage
// wäre zu klein); nichts wird hochgeladen. Ohne IndexedDB (z. B. privates Fenster) gilt das Bild bis zum Neuladen.
const DB = 'kairo-focus'
const STORE = 'backdrop'
const KEY = 'image'
export const MAX_IMAGE = 30 * 1024 * 1024

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = act(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export const isImage = (f: File) => f.type.startsWith('image/') && f.size <= MAX_IMAGE

export async function loadImage(): Promise<Blob | null> {
  try {
    const blob = await run<Blob | undefined>('readonly', (s) => s.get(KEY))
    return blob instanceof Blob ? blob : null
  } catch {
    return null
  }
}
export async function saveImage(blob: Blob): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(blob, KEY))
  } catch {
    /* nicht gemerkt, gilt bis zum Neuladen */
  }
}
export async function clearImage(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY))
  } catch {
    /* nichts da */
  }
}
