// Steuerung des eingebetteten YouTube-Players über postMessage, ohne das Skript der IFrame-API zu laden.
// Der Player meldet nach „listening“ Zeit, Zustand und Ton; Befehle gehen nur an youtube-nocookie.com.
import { onBeforeUnmount, ref, type Ref } from 'vue'

const PLAYER = 'https://www.youtube-nocookie.com'
const PLAYING = 1
const PAUSED = 2
const BUFFERING = 3
const ENDED = 0
const CUED = 5

export function usePlayer(frame: Ref<HTMLIFrameElement | undefined>) {
  const paused = ref(false)
  const muted = ref(false)
  let time = 0
  let state = -2
  let check: ReturnType<typeof setTimeout> | undefined

  function post(data: object) {
    frame.value?.contentWindow?.postMessage(JSON.stringify(data), PLAYER)
  }
  const send = (func: string, args: unknown[] = []) => post({ event: 'command', func, args })

  function onMessage(e: MessageEvent) {
    if (e.origin !== PLAYER || e.source !== frame.value?.contentWindow) return
    let data: { info?: Record<string, unknown> } | undefined
    try {
      data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
    } catch {
      return
    }
    const info = data?.info
    if (!info || typeof info !== 'object') return
    if (typeof info.currentTime === 'number') time = info.currentTime
    if (typeof info.playerState === 'number') {
      state = info.playerState
      if (state === PLAYING || state === BUFFERING) paused.value = false
      else if (state === PAUSED || state === ENDED || state === CUED) paused.value = true
    }
    if (typeof info.muted === 'boolean') muted.value = info.muted
  }
  window.addEventListener('message', onMessage)
  onBeforeUnmount(() => {
    window.removeEventListener('message', onMessage)
    clearTimeout(check)
  })

  return {
    paused,
    muted,
    /** Zeit der letzten Meldung, damit ein neu geladener Player dort weitermacht. */
    time: () => time,
    /** Nach dem Laden des iframes: um Meldungen bitten und den Ton wie zuletzt setzen. */
    loaded() {
      post({ event: 'listening', id: 'kairo-focus', channel: 'widget' })
      if (muted.value) send('mute')
      // Autoplay allein genügt nicht immer: selbst starten, und zeigt der Player nach kurzer Zeit nichts
      // an, steht die Leiste auf „Fortsetzen“ (ein Klick startet), statt fälschlich „läuft“ zu melden.
      state = -2
      send('playVideo')
      clearTimeout(check)
      check = setTimeout(() => {
        if (state !== PLAYING && state !== BUFFERING) paused.value = true
      }, 2500)
    },
    toggle() {
      clearTimeout(check)
      paused.value = !paused.value
      send(paused.value ? 'pauseVideo' : 'playVideo')
    },
    toggleMute() {
      muted.value = !muted.value
      send(muted.value ? 'mute' : 'unMute')
    },
    reset() {
      clearTimeout(check)
      paused.value = false
      state = -2
      time = 0
    },
  }
}
