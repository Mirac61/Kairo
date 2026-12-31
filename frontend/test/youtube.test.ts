// YouTube-Links: nur echte YouTube-Adressen, Player-Adresse aus geprüften IDs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { youtubeEmbed } from '../src/lib/youtube.ts'

const BASE = 'https://www.youtube-nocookie.com/embed/'
const one = `${BASE}jfKfPfyJRdk?autoplay=1&playsinline=1&loop=1&playlist=jfKfPfyJRdk`

test('übliche Linkformen ergeben denselben Player', () => {
  for (const link of [
    'https://www.youtube.com/watch?v=jfKfPfyJRdk&t=30s',
    'youtube.com/watch?v=jfKfPfyJRdk',
    'https://youtu.be/jfKfPfyJRdk?si=abc',
    'https://m.youtube.com/shorts/jfKfPfyJRdk',
    'https://www.youtube.com/live/jfKfPfyJRdk',
    ' https://music.youtube.com/watch?v=jfKfPfyJRdk ',
    'https://www.youtube.com/watch?v=jfKfPfyJRdk&list=RDjfKfPfyJRdk&start_radio=1',
  ])
    assert.equal(youtubeEmbed(link), one, link)
})

test('Playlists, mit und ohne Video', () => {
  const list = 'PLOHoVaTp8R7dfrJW5pumS0iD_dhlXKv17'
  assert.equal(
    youtubeEmbed(`https://www.youtube.com/playlist?list=${list}`),
    `${BASE}videoseries?autoplay=1&playsinline=1&loop=1&list=${list}`,
  )
  assert.equal(
    youtubeEmbed(`https://www.youtube.com/watch?v=jfKfPfyJRdk&list=${list}`),
    `${BASE}jfKfPfyJRdk?autoplay=1&playsinline=1&loop=1&list=${list}`,
  )
})

test('alles andere wird abgelehnt', () => {
  for (const bad of [
    '',
    'lofi beats',
    'https://youtube.com.evil.example/watch?v=jfKfPfyJRdk',
    'https://evil.example/?u=https://youtu.be/jfKfPfyJRdk',
    'javascript:alert(1)',
    'https://youtube.com/watch?v="><script>',
    'https://youtube.com/@kanal',
    'https://youtu.be/kurz',
  ])
    assert.equal(youtubeEmbed(bad), null, bad)
})
