// YouTube-Links zum Abspielen auf der Fokus-Seite. Die Adresse für den Player wird nur aus geprüften
// IDs gebaut; was eingefügt wurde, landet nie selbst im iframe.
const VIDEO = /^[\w-]{11}$/
const LIST = /^[\w-]{10,64}$/

export function youtubeEmbed(input: string): string | null {
  const text = input.trim()
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  const [, first = '', second = ''] = url.pathname.split('/')
  let video = ''
  if (host === 'youtu.be') video = first
  else if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null
  else if (first === 'watch') video = url.searchParams.get('v') ?? ''
  else if (['shorts', 'live', 'embed'].includes(first)) video = second
  if (!VIDEO.test(video) || video === 'videoseries') video = ''
  const list = url.searchParams.get('list') ?? ''
  const params = new URLSearchParams({ autoplay: '1', playsinline: '1', loop: '1' })
  // „Mix“-Listen (RD…) startet der eingebettete Player nicht: dann nur das Video.
  if (LIST.test(list) && !list.startsWith('RD')) params.set('list', list)
  else if (video)
    params.set('playlist', video) // ein einzelnes Video wiederholt sich nur so
  else return null
  return `https://www.youtube-nocookie.com/embed/${video || 'videoseries'}?${params}`
}
