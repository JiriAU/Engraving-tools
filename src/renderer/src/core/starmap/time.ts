/**
 * Clock time to the turn of the sky: a date and time on the clock of a time
 * zone becomes a moment in universal time, then a Julian day, then the
 * sidereal time at a longitude: which way the sky faces.
 *
 * Time zones come from the system's own list (Intl), with their summer time
 * and their history, so a date in 1975 gets the clock rules of 1975.
 */

export interface ClockTime {
  year: number
  /** 1 to 12 */
  month: number
  day: number
  hour: number
  minute: number
}

const DAY_MS = 86_400_000
/** The Julian day of 1 January 2000 at noon, the epoch of the star positions. */
export const J2000 = 2451545

const formats = new Map<string, Intl.DateTimeFormat>()
function format(zone: string): Intl.DateTimeFormat {
  let f = formats.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' })
    formats.set(zone, f)
  }
  return f
}

/** Whether the system knows the time zone. */
export function knownZone(zone: string): boolean {
  try {
    format(zone)
    return true
  } catch {
    return false
  }
}

/** How far the zone's clocks are ahead of universal time at a moment, in minutes. */
export function zoneOffset(utcMs: number, zone: string): number {
  const parts: Record<string, string> = {}
  for (const p of format(zone).formatToParts(new Date(utcMs))) parts[p.type] = p.value
  const year = parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year)
  const asUtc = Date.UTC(year, Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
  // whole seconds only: formatToParts drops the milliseconds
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 1000) / 60
}

function utcOf(t: ClockTime): number {
  const ms = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute)
  // Date.UTC takes years 0 to 99 as 1900 to 1999
  return t.year >= 0 && t.year < 100 ? new Date(ms).setUTCFullYear(t.year) : ms
}

/**
 * The moment a clock in the zone shows the time. When the clocks go back and
 * the time comes twice, the first is taken; when they go forward and it never
 * comes, the moment an hour on.
 */
export function clockToUtc(t: ClockTime, zone: string): number {
  const wall = utcOf(t)
  // the zone's offsets half a day either side: a change of clocks lies between them at most
  const before = zoneOffset(wall - DAY_MS / 2, zone)
  const after = zoneOffset(wall + DAY_MS / 2, zone)
  const fits = [before, after].map((o) => wall - o * 60_000).filter((m) => zoneOffset(m, zone) * 60_000 === wall - m)
  if (fits.length > 0) return Math.min(...fits)
  return wall - before * 60_000
}

export function julianDay(utcMs: number): number {
  return utcMs / DAY_MS + 2440587.5
}

/** Wrap an angle in degrees into 0 to 360. */
export function degrees360(a: number): number {
  return ((a % 360) + 360) % 360
}

/**
 * Local mean sidereal time in degrees: the right ascension on the meridian.
 * Longitude east of Greenwich is positive. (Meeus, Astronomical Algorithms,
 * formula 12.4.)
 */
export function siderealTime(jd: number, longitude: number): number {
  const d = jd - J2000
  const t = d / 36525
  return degrees360(280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - (t * t * t) / 38710000 + longitude)
}
