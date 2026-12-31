// Musik auf der Fokus-Seite: ein paar ruhige Stücke aus dem Web-Audio-Baukasten (keine Audiodateien, keine Fremdrechte)
// oder eigene Dateien, die den Browser nicht verlassen.
export const PIECES = { pads: 'Flächen', bells: 'Glocken', lofi: 'Lo-Fi' } as const
export type Piece = keyof typeof PIECES

export interface Playing {
  stop: () => void
  next?: () => void
}

// Am7, Fmaj7, Cmaj7, G6 und a-Moll-Pentatonik (MIDI-Nummern)
const CHORDS = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [48, 55, 59, 64],
  [55, 59, 62, 64],
]
const SCALE = [69, 72, 74, 76, 79, 81]
const BEAT = 60 / 72

export function playPiece(piece: Piece): Playing {
  const ctx = new AudioContext()
  const out = new GainNode(ctx, { gain: 0.6 })
  const soft = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1800 })
  soft.connect(out).connect(ctx.destination)
  const echo = new DelayNode(ctx, { delayTime: BEAT * 0.75 })
  const back = new GainNode(ctx, { gain: 0.35 })
  echo.connect(back).connect(echo)
  echo.connect(soft)

  const noise = ctx.createBuffer(1, ctx.sampleRate / 20, ctx.sampleRate)
  noise.getChannelData(0).forEach((_, i, d) => (d[i] = Math.random() * 2 - 1))

  function envelope(at: number, attack: number, length: number, level: number, to: AudioNode) {
    const g = new GainNode(ctx, { gain: 0 })
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(level, at + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, at + length)
    g.connect(to)
    return g
  }
  function note(
    midi: number,
    at: number,
    length: number,
    level: number,
    attack = 0.02,
    to: AudioNode = soft,
  ) {
    const frequency = 440 * 2 ** ((midi - 69) / 12)
    const osc = new OscillatorNode(ctx, { type: 'triangle', frequency })
    osc.connect(envelope(at, attack, length, level, to))
    osc.start(at)
    osc.stop(at + length)
  }
  function kick(at: number) {
    const osc = new OscillatorNode(ctx, { frequency: 110 })
    osc.frequency.exponentialRampToValueAtTime(40, at + 0.2)
    osc.connect(envelope(at, 0.005, 0.3, 0.35, out))
    osc.start(at)
    osc.stop(at + 0.3)
  }
  function hat(at: number) {
    const src = new AudioBufferSourceNode(ctx, { buffer: noise })
    const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 7000 })
    src.connect(high).connect(envelope(at, 0.002, 0.05, 0.05, out))
    src.start(at)
  }

  function beat(step: number, at: number) {
    const chord = CHORDS[Math.floor(step / 8) % CHORDS.length]!
    const bar = step % 8 === 0
    if (piece === 'pads' && bar) chord.forEach((m) => note(m, at, BEAT * 8 + 2, 0.06, 2.5))
    if (piece === 'bells') {
      if (step % 16 === 0) note(chord[0]! - 12, at, BEAT * 16, 0.07, 3)
      if (Math.random() < 0.5) {
        const m = SCALE[Math.floor(Math.random() * SCALE.length)]!
        note(m, at, 3, 0.08, 0.01)
        note(m, at, 3, 0.04, 0.01, echo)
      }
    }
    if (piece === 'lofi') {
      if (bar) chord.forEach((m) => note(m, at, BEAT * 8, 0.05, 0.1))
      if (step % 2 === 0) kick(at)
      hat(at + BEAT / 2)
    }
  }

  // Mit Vorlauf planen: im Hintergrund feuern Timer nur noch selten.
  let step = 0
  let due = ctx.currentTime + 0.1
  const plan = () => {
    due = Math.max(due, ctx.currentTime)
    while (due < ctx.currentTime + 3) {
      beat(step++, due)
      due += BEAT
    }
  }
  plan()
  const timer = setInterval(plan, 500)
  return {
    stop: () => {
      clearInterval(timer)
      void ctx.close()
    },
  }
}

export function playFiles(files: File[], onTrack: (name: string) => void): Playing {
  const audio = new Audio()
  let at = 0
  function play() {
    const file = files[at]!
    URL.revokeObjectURL(audio.src)
    audio.src = URL.createObjectURL(file)
    onTrack(file.name.replace(/\.[^.]+$/, ''))
    void audio.play().catch(() => {}) // nicht abspielbar: „Weiter“ geht zur nächsten
  }
  function next() {
    at = (at + 1) % files.length
    play()
  }
  audio.onended = next
  play()
  return {
    next,
    stop: () => {
      audio.onended = null
      audio.pause()
      URL.revokeObjectURL(audio.src)
    },
  }
}
