// Mikrofon für Jarvis: Aufnahme als Blob, im Gespräch mit automatischem Stopp nach einer Sprechpause.

// Browser geben das Mikrofon nur über HTTPS (oder localhost) frei.
export const canRecord = () =>
  typeof window !== 'undefined' &&
  window.isSecureContext &&
  !!navigator.mediaDevices?.getUserMedia &&
  typeof MediaRecorder !== 'undefined'

// shortcut: fester Pegel statt Kalibrierung, reicht im ruhigen Raum; bei viel Hintergrundlärm messen und anheben.
const SPEECH_RMS = 0.02
const PAUSE_MS = 1500 // so lange still nach dem Sprechen = fertig
const NOBODY_MS = 8000 // gar nichts gesagt = aufhören zu lauschen

// Pausen-Erkennung ohne Browser-APIs, damit sie testbar ist: feed() sagt, ob die Aufnahme enden soll.
export function silence(start: number) {
  let spoke = false
  let quietSince = start
  return {
    feed(rms: number, now: number): boolean {
      if (rms > SPEECH_RMS) {
        spoke = true
        quietSince = now
        return false
      }
      return now - quietSince > (spoke ? PAUSE_MS : NOBODY_MS)
    },
    get spoke() {
      return spoke
    },
  }
}

export interface Recording {
  stop(): void
  // Beenden und verwerfen: done liefert null, es geht nichts an die Spracherkennung.
  cancel(): void
  // Aufnahme, oder null, wenn verworfen oder im Gespräch niemand gesprochen und keiner selbst gestoppt hat.
  done: Promise<Blob | null>
}

// Mit ctx (im Gespräch) stoppt die Aufnahme nach einer Sprechpause. ctx muss im Klick entstanden sein,
// sonst bleibt er auf manchen Browsern „suspended“ und misst nur Stille.
export function record(stream: MediaStream, ctx?: AudioContext, maxMs = 120_000): Recording {
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  let byHand = false // von außen beendet: Aufnahme behalten, auch wenn die Pegelmessung nichts erkannt hat
  let discard = false
  const stop = () => {
    if (rec.state !== 'inactive') rec.stop()
  }
  const maxTimer = setTimeout(stop, maxMs)
  let tick: ReturnType<typeof setInterval> | undefined
  const quiet = silence(Date.now())
  let src: MediaStreamAudioSourceNode | undefined
  if (ctx) {
    const an = ctx.createAnalyser()
    an.fftSize = 1024
    src = ctx.createMediaStreamSource(stream)
    src.connect(an)
    const buf = new Float32Array(an.fftSize)
    tick = setInterval(() => {
      an.getFloatTimeDomainData(buf)
      let sum = 0
      for (const x of buf) sum += x * x
      if (quiet.feed(Math.sqrt(sum / buf.length), Date.now())) stop()
    }, 100)
  }
  const done = new Promise<Blob | null>((resolve) => {
    rec.onstop = () => {
      clearTimeout(maxTimer)
      clearInterval(tick)
      src?.disconnect()
      resolve(
        discard || (ctx && !quiet.spoke && !byHand)
          ? null
          : new Blob(chunks, { type: rec.mimeType || 'audio/webm' }),
      )
    }
  })
  rec.start()
  return {
    stop() {
      byHand = true
      stop()
    },
    cancel() {
      discard = true
      stop()
    },
    done,
  }
}

// Leeres WAV: einmal im Klick abgespielt, darf das Audio-Element später ohne Klick abspielen (iOS).
export const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
