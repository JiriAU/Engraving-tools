/**
 * Font files the user added to the app, kept so a job can be opened again
 * later without the file. Each is stored whole, as text, in fonts.json.
 */

export interface AddedFont {
  id: string
  /** the file it came from, for display */
  fileName: string
  family: string
  style: string
  /** the font file, base64 */
  data: string
}

export function parseFontLibrary(text: string | null): AddedFont[] {
  if (!text) return []
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return []
  }
  const list = (raw as { fonts?: unknown } | null)?.fonts
  if (!Array.isArray(list)) return []
  const out: AddedFont[] = []
  for (const item of list) {
    const f = item as Partial<AddedFont> | null
    if (!f || typeof f.id !== 'string' || f.id === '' || typeof f.data !== 'string' || f.data === '') continue
    if (out.some((o) => o.id === f.id)) continue
    out.push({
      id: f.id,
      fileName: typeof f.fileName === 'string' ? f.fileName : '',
      family: typeof f.family === 'string' && f.family !== '' ? f.family : 'Unnamed font',
      style: typeof f.style === 'string' && f.style !== '' ? f.style : 'Regular',
      data: f.data
    })
  }
  return out
}

export function serializeFontLibrary(fonts: AddedFont[]): string {
  return JSON.stringify({ version: 1, fonts })
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step))
  return btoa(binary)
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export interface FontChoice {
  id: string
  family: string
  style: string
}

const STYLE_ORDER = ['regular', 'book', 'roman', 'normal', 'medium']

/** Fonts in the order of a font menu: by family, the plain style of each family first. */
export function sortFonts<T extends FontChoice>(fonts: T[]): T[] {
  const rank = (style: string): number => {
    const i = STYLE_ORDER.indexOf(style.toLowerCase())
    return i < 0 ? STYLE_ORDER.length : i
  }
  return [...fonts].sort((a, b) => a.family.localeCompare(b.family) || rank(a.style) - rank(b.style) || a.style.localeCompare(b.style))
}

const LIKELY = ['Arial', 'Helvetica', 'Helvetica Neue', 'Segoe UI', 'Liberation Sans', 'DejaVu Sans', 'Noto Sans']

/** A plain, readable font to start with: a common one when it is there, otherwise the first. */
export function defaultFont<T extends FontChoice>(fonts: T[]): T | null {
  const sorted = sortFonts(fonts)
  for (const family of LIKELY) {
    const hit = sorted.find((f) => f.family === family)
    if (hit) return hit
  }
  return sorted[0] ?? null
}
