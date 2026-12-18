/**
 * Keep-out zones: parts of a tumbler that artwork must stay out of, such as a handle,
 * a maker's logo plate or a weld seam.
 *
 * A zone is a patch on the surface: so wide around the tumbler, from so far below the
 * rim, so far down. Its width is a length, as measured with a ruler, so on a tapered
 * tumbler it takes up more of the turn where the tumbler is narrower.
 */

import type { Pt } from '../bezier/cubic'
import { travelAt } from './machine'
import type { PatternCopy } from './pattern'
import { type ProfileModel, diameterAt } from './profile'

export interface Zone {
  name: string
  /** where its middle is around the tumbler, in degrees from the front; positive to the viewer's right, 180 is the back */
  at: number
  /** how wide it is, measured around the surface */
  width: number
  /** surface distance from the rim to its upper edge */
  top: number
  /** how far it runs down the surface from there */
  height: number
  /**
   * For something that sticks out, like a handle: the most the tumbler can turn on the
   * rotary with it in the way, in degrees. 0 when it does not limit the turn.
   */
  turn: number
}

/** The most zones a tumbler can have. */
export const MAX_ZONES = 12

/** Zones to start from, by what they are for. */
export const ZONE_KINDS: { value: string; label: string; zone: Zone }[] = [
  { value: 'handle', label: 'Handle', zone: { name: 'Handle', at: 180, width: 30, top: 20, height: 100, turn: 270 } },
  { value: 'plate', label: 'Logo plate', zone: { name: 'Logo plate', at: 180, width: 40, top: 30, height: 20, turn: 0 } },
  // as long as most tumblers; the panel makes it the length of the one in hand
  { value: 'seam', label: 'Weld seam', zone: { name: 'Weld seam', at: 180, width: 4, top: 0, height: 300, turn: 0 } }
]

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

/** An angle in degrees brought into -180 (not included) up to 180. */
export function wrapDegrees(a: number): number {
  const t = ((a % 360) + 360) % 360
  return t > 180 ? t - 360 : t
}

/** A zone from what a file holds, with every number made usable; null when it is not a zone at all. */
export function readZone(value: unknown): Zone | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const z = value as Record<string, unknown>
  if (typeof z.width !== 'number' || typeof z.height !== 'number') return null
  return {
    name: typeof z.name === 'string' ? z.name.slice(0, 60) : '',
    at: wrapDegrees(finite(z.at, 180)),
    width: Math.max(0, finite(z.width, 0)),
    top: Math.max(0, finite(z.top, 0)),
    height: Math.max(0, finite(z.height, 0)),
    turn: clamp(finite(z.turn, 0), 0, 360)
  }
}

/** The zones a file holds, as a list that can be used; what is not a zone is dropped. */
export function readZones(value: unknown): Zone[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((v) => readZone(v) ?? []).slice(0, MAX_ZONES)
}

/** The name to call a zone by: its own, or its place in the list. */
export function zoneName(zone: Zone, index: number): string {
  return zone.name.trim() || `Zone ${index + 1}`
}

/** The part of a zone that lies on the tumbler, as surface distances from the rim; null when none of it does. */
export function zoneSpan(profile: ProfileModel, zone: Zone): { top: number; bottom: number } | null {
  if (!(zone.width > 0) || !(zone.height > 0)) return null
  const top = clamp(zone.top, 0, profile.length)
  const bottom = clamp(zone.top + zone.height, 0, profile.length)
  return bottom - top > 1e-6 ? { top, bottom } : null
}

/** A zone is cut into pieces no taller than this, each as wide as the zone where it lies. */
const SLICE = 12

/**
 * A zone as things a pattern keeps its shapes away from: upright rectangles on the
 * surface, described like the copies of a pattern so the same test of distance serves.
 */
export function zoneBlocks(profile: ProfileModel, zone: Zone): PatternCopy[] {
  const span = zoneSpan(profile, zone)
  if (!span) return []
  const phi = (wrapDegrees(zone.at) * Math.PI) / 180
  const count = Math.max(1, Math.ceil((span.bottom - span.top) / SLICE))
  const height = (span.bottom - span.top) / count
  const blocks: PatternCopy[] = []
  for (let i = 0; i < count; i++) {
    const s = span.top + (i + 0.5) * height
    const d = diameterAt(profile, s)
    // no wider than the tumbler is around
    const width = Math.min(zone.width, Math.PI * d)
    blocks.push({ slot: -1 - i, shape: 0, phi, s, d, width, height, rotation: 0, cellW: width, cellH: height })
  }
  return blocks
}

/** How a part of the tumbler's surface is laid out flat: as the laser file, or as the picture on the 3D tumbler. */
export interface ZoneFrame {
  /** flat distance for one radian of turn */
  perRadian: number
  /** flat distance for one whole turn */
  turn: number
  /** tilt of the tumbler on the rotary, radians */
  tilt: number
  /** laser travel at the top of the band, which is where the flat picture's height starts */
  origin: number
  /**
   * The stretch of the flat picture that is looked at, from left to right. The zone is cut
   * to it, and a part of the zone that lies a whole turn away comes in too: so a zone across
   * the seam of a wrap shows at both ends. Null lays the zone out once, uncut.
   */
  within: { uMin: number; uMax: number } | null
}

/** Steps a zone's sides are drawn in for every section of the tumbler it crosses. */
const SIDE_STEPS = 8

/**
 * The outline of a zone laid out flat, x across and y down. More than one ring when
 * the zone reaches into the stretch that is looked at from both ends.
 */
export function zoneRings(profile: ProfileModel, zone: Zone, frame: ZoneFrame): Pt[][] {
  const span = zoneSpan(profile, zone)
  if (!span) return []
  // the sides bend at every change of section, so each section gets its own steps
  const stops = [span.top]
  for (const sec of profile.sections) {
    const a = Math.max(span.top, sec.s0)
    const b = Math.min(span.bottom, sec.s1)
    if (b - a <= 1e-9) continue
    for (let i = 1; i <= SIDE_STEPS; i++) stops.push(a + ((b - a) * i) / SIDE_STEPS)
  }
  const middle = ((wrapDegrees(zone.at) * Math.PI) / 180) * frame.perRadian
  const rows = stops.map((s) => {
    const half = Math.min(Math.PI, zone.width / diameterAt(profile, s)) * frame.perRadian
    return { left: middle - half, right: middle + half, y: travelAt(profile, s, frame.tilt) - frame.origin }
  })
  const rings: Pt[][] = []
  for (const shift of frame.within ? [-frame.turn, 0, frame.turn] : [0]) {
    const lo = frame.within ? frame.within.uMin : -Infinity
    const hi = frame.within ? frame.within.uMax : Infinity
    const cut = rows.map((r) => ({ left: clamp(r.left + shift, lo, hi), right: clamp(r.right + shift, lo, hi), y: r.y }))
    if (!cut.some((r) => r.right - r.left > 1e-6)) continue
    rings.push([...cut.map((r) => ({ x: r.left, y: r.y })), ...cut.reverse().map((r) => ({ x: r.right, y: r.y }))])
  }
  return rings
}

/** How far the tumbler has to turn for a design this wide in the laser file, in degrees. */
export function turnNeeded(width: number, turn: number): number {
  return turn > 0 ? clamp((width / turn) * 360, 0, 360) : 0
}

/** The zones whose handle does not let the tumbler turn as far as the design needs, with what they allow. */
export function turnShortfalls(zones: Zone[], needed: number): { index: number; allowed: number }[] {
  return zones.flatMap((zone, index) => (zone.turn > 0 && zone.turn < 360 && needed > zone.turn + 0.5 ? [{ index, allowed: zone.turn }] : []))
}
