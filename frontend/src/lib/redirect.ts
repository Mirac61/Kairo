// Gültig ist nur ein Pfad in Kairo: genau ein führender Schrägstrich, keine Zeichen,
// die der Browser beim Auflösen umdeutet (Backslash, Leerraum, Steuerzeichen).
export function safeRedirect(target: unknown): string {
  if (typeof target !== 'string' || !/^\/(?!\/)[^\\\s\p{Cc}]*$/u.test(target)) return '/'
  return /^\/(login|setup)\/?([?#]|$)/i.test(target) ? '/' : target
}

export const captureLink = (text: string) => `/tasks?new=1&text=${encodeURIComponent(text)}`
