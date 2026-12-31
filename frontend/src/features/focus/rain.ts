// Regen aus gefiltertem Rauschen, ohne Audiodatei. Liefert die Funktion zum Abstellen.
export function startRain(): () => void {
  const ctx = new AudioContext()
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const noise = new AudioBufferSourceNode(ctx, { buffer, loop: true })
  const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 300 })
  const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2400 })
  const volume = new GainNode(ctx, { gain: 0 })
  volume.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 1.5)
  noise.connect(high).connect(low).connect(volume).connect(ctx.destination)
  noise.start()
  return () => void ctx.close()
}
