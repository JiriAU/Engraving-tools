/** Times as people write them and as laser software shows them. */

/**
 * Seconds from what was typed: "12:30" (minutes and seconds), "1:02:30"
 * (hours first), "12.5" (minutes), "1h 5m", "12 min 30 s". Null when it is
 * none of these.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase().replace(',', '.')
  if (t === '') return null
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t) * 60
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t)
  if (clock) {
    const [a, b, c] = [Number(clock[1]), Number(clock[2]), clock[3] === undefined ? null : Number(clock[3])]
    if (b > 59 || (c !== null && c > 59)) return null
    return c === null ? a * 60 + b : a * 3600 + b * 60 + c
  }
  const parts = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/.exec(t)
  if (parts && (parts[1] !== undefined || parts[2] !== undefined || parts[3] !== undefined)) {
    return Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0)
  }
  return null
}

function two(n: number): string {
  return String(n).padStart(2, '0')
}

/** Seconds as a clock: "12:30", or "1:02:30" from an hour up. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** Seconds in words, for a sentence: "45 s", "12 min", "1 h 5 min". */
export function describeDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0))
  if (s < 60) return `${s} s`
  if (s < 600) {
    const rest = s % 60
    return rest === 0 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 60)} min ${rest} s`
  }
  const minutes = Math.round(s / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`
}
