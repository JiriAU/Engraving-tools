/**
 * Living hinges: rows of staggered straight cuts that let a sheet of plywood
 * or MDF bend, worked out for the radius and the angle it has to bend round.
 *
 * Sizes are in millimetres. x runs along the panel, the way it bends, and y
 * across it, along the cuts; the file has y downward. The cuts of one row are
 * `cut` long with a `bridge` of material left between them, and every other
 * row is shifted half a step, so that each bridge sits in the middle of the
 * cuts of the rows beside it. Cuts that run over the edge of the panel are cut
 * open there.
 *
 * The part that flexes has to be as long as the arc it bends round, measured
 * along the middle of the material: (radius + thickness / 2) x the angle in
 * radians. The rows cover that length, centred on it.
 */

import { lineSeg } from '../bezier/cubic'
import type { Subpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { circle } from '../shape/region'
import { CUT_LAST_COLOR, cutStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export interface HingePattern {
  /** between two rows of cuts */
  spacing: number
  /** how long each cut is */
  cut: number
  /** the material left between two cuts in a row */
  bridge: number
}

export interface HingeOptions extends HingePattern {
  material: { thickness: number; kerf: number }
  /** the inside radius of the bend */
  radius: number
  /** how far it bends, in degrees */
  angle: number
  /** across the panel, along the cuts */
  width: number
  /** flat panel before and after the part that bends */
  before: number
  after: number
}

export interface Line {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Hinge {
  /** how long the part that bends is */
  flex: number
  /** where it starts along the panel */
  start: number
  /** the whole panel */
  length: number
  width: number
  rows: number
  /** how far each row of cuts has to turn, in degrees */
  perRow: number
  cuts: Line[]
  warnings: string[]
  notes: string[]
}

/** Strips of material narrower than this between two rows burn through or break. */
const THIN = 0.8
/** Above this much turn for each row, a bend is tight: try a test strip first. */
const TIGHT_ROW = 8
/** A piece of a cut shorter than this at the edge is left out. */
const STUB = 1

const mm = (v: number): string => String(+v.toFixed(1))

/** How long the part that bends has to be: the arc along the middle of the material. */
export function flexLength(radius: number, angle: number, thickness: number): number {
  return ((radius + thickness / 2) * angle * Math.PI) / 180
}

/** The cuts of a pattern over a band `from` to `to` along x, `width` across, y from 0. */
export function hingeCuts(p: HingePattern, from: number, to: number, width: number): { cuts: Line[]; rows: number } {
  const span = Math.max(0, to - from)
  const rows = Math.max(2, Math.ceil(span / p.spacing - 1e-9) + 1)
  const first = from + (span - (rows - 1) * p.spacing) / 2
  const step = p.cut + p.bridge
  const cuts: Line[] = []
  for (let r = 0; r < rows; r++) {
    const x = first + r * p.spacing
    // the even rows have a cut in the middle, the odd ones a bridge there
    const shift = r % 2 === 0 ? 0 : step / 2
    const k0 = Math.floor((-width / 2 - shift - p.cut / 2) / step)
    const k1 = Math.ceil((width / 2 - shift + p.cut / 2) / step)
    for (let k = k0; k <= k1; k++) {
      const mid = width / 2 + shift + k * step
      const y1 = Math.max(0, mid - p.cut / 2)
      const y2 = Math.min(width, mid + p.cut / 2)
      if (y2 - y1 >= STUB) cuts.push({ x1: x, y1, x2: x, y2 })
    }
  }
  return { cuts, rows }
}

export function makeHinge(o: HingeOptions): Hinge {
  const t = o.material.thickness
  if (!(t > 0)) throw new Error('The material needs a thickness.')
  if (!(o.radius >= 0)) throw new Error('The radius cannot be less than nothing.')
  if (!(o.angle > 0 && o.angle <= 360)) throw new Error('The bend needs an angle from 1 to 360 degrees.')
  if (!(o.width > 0)) throw new Error('The panel needs a width.')
  if (!(o.before >= 0 && o.after >= 0)) throw new Error('The flat parts cannot be shorter than nothing.')
  if (!(o.spacing > 0 && o.cut > 0 && o.bridge > 0)) throw new Error('The spacing, the cuts and the bridges each need a size.')
  if (o.cut >= o.width) throw new Error('The cuts are longer than the panel is wide: make them shorter, so that every row keeps some bridges.')
  const flex = flexLength(o.radius, o.angle, t)
  const start = o.before
  const length = o.before + flex + o.after
  const { cuts, rows } = hingeCuts(o, start, start + flex, o.width)
  const perRow = o.angle / Math.max(1, rows - 1)

  const warnings: string[] = []
  const strip = o.spacing - o.material.kerf
  if (strip < THIN) warnings.push(`Only ${mm(strip)} mm of material is left between the rows: it burns through or breaks. Space them wider.`)
  if (perRow > TIGHT_ROW) warnings.push(`Each row has to turn ${mm(perRow)}°: a tight bend. Cut a test strip first, or space the rows closer.`)
  if (o.bridge < t) warnings.push(`Bridges narrower than the material is thick (${mm(t)} mm) twist off easily.`)
  if (o.radius < 2 * t) warnings.push(`A radius under twice the thickness is very tight for wood: thinner material bends rounder.`)
  const overhang = (Math.max(2, Math.ceil(flex / o.spacing - 1e-9) + 1) - 1) * o.spacing - flex
  if (o.before < overhang / 2 || o.after < overhang / 2) warnings.push('The cuts run past the end of the panel: give it a flat part before and after the bend.')
  const notes = [
    `The part that bends is ${mm(flex)} mm long: the arc along the middle of the material, (radius + half the thickness) × the angle.`,
    'Cut the hinge first (red), then the outline (purple), so the panel stays put while the cuts are made. Bend it slowly, along the cuts; a little steam or water on the outside helps a tight bend.'
  ]
  return { flex, start, length, width: o.width, rows, perRow, cuts, warnings, notes }
}

function lineCurves(lines: Line[], dy = 0, flip = 0): Subpath[] {
  return lines.map((l) => {
    const a = { x: l.x1, y: flip ? flip - l.y1 + dy : l.y1 + dy }
    const b = { x: l.x2, y: flip ? flip - l.y2 + dy : l.y2 + dy }
    return { start: a, segs: [lineSeg(a, b)], closed: false }
  })
}

function rect(x: number, y: number, w: number, h: number): Subpath {
  return regionToCurves([
    [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h }
    ]
  ])[0]
}

/** The file: the hinge cuts in red, cut first, and the outline of the panel in purple, cut last. */
export function hingeFile(h: Hinge): { group: FlatGroup; page: Rect } {
  const cuts: FlatNode = { type: 'path', subpaths: lineCurves(h.cuts), style: cutStyle() }
  const edge: FlatNode = { type: 'path', subpaths: [rect(0, 0, h.length, h.width)], style: cutStyle(CUT_LAST_COLOR) }
  return {
    group: {
      type: 'group',
      children: [
        { type: 'group', id: 'cut', label: 'Cut first: hinge', children: [cuts] },
        { type: 'group', id: 'cut-edge', label: 'Cut last: outline', children: [edge] }
      ]
    },
    page: { x: 0, y: 0, width: h.length, height: h.width }
  }
}

/** The spacings a test strip tries: the one chosen, two closer and two wider. */
export function testSpacings(spacing: number, kerf: number): number[] {
  const out = [0.6, 0.8, 1, 1.25, 1.5].map((f) => +(spacing * f).toFixed(2))
  return out.filter((s, i) => s - kerf >= THIN / 2 && out.indexOf(s) === i)
}

/** How wide a test strip is, and how long its flat ends are. */
const STRIP_WIDTH = 30
const STRIP_END = 20
const STRIP_GAP = 4

/**
 * Test strips, one for each spacing, the same cuts and bridges, each with a hinge as long as
 * the bend asks for. Small holes at one end tell them apart: one hole for the first spacing,
 * two for the second, and so on.
 */
export function testStripsFile(o: HingeOptions, spacings: number[]): { group: FlatGroup; page: Rect } {
  const flex = flexLength(o.radius, o.angle, o.material.thickness)
  const length = 2 * STRIP_END + flex
  const width = Math.min(STRIP_WIDTH, o.width)
  const cutPaths: Subpath[] = []
  const edges: Subpath[] = []
  spacings.forEach((spacing, i) => {
    const dy = i * (width + STRIP_GAP)
    const pattern = { spacing, cut: Math.min(o.cut, width - o.bridge), bridge: o.bridge }
    cutPaths.push(...lineCurves(hingeCuts(pattern, STRIP_END, STRIP_END + flex, width).cuts, dy))
    for (let k = 0; k <= i; k++) cutPaths.push(...regionToCurves([circle(5 + k * 3, dy + width / 2, 1)]))
    edges.push(rect(0, dy, length, width))
  })
  const height = spacings.length * (width + STRIP_GAP) - STRIP_GAP
  return {
    group: {
      type: 'group',
      children: [
        { type: 'group', id: 'cut', label: 'Cut first: hinges and marks', children: [{ type: 'path', subpaths: cutPaths, style: cutStyle() }] },
        { type: 'group', id: 'cut-edge', label: 'Cut last: outlines', children: [{ type: 'path', subpaths: edges, style: cutStyle(CUT_LAST_COLOR) }] }
      ]
    },
    page: { x: 0, y: 0, width: length, height }
  }
}

/** A hinge that bent well in a material, kept to use again. */
export interface HingeRecord {
  id: string
  material: string
  thickness: number
  spacing: number
  cut: number
  bridge: number
  /** the tightest inside radius it bent round without cracking */
  radius: number
  note: string
  /** ISO date it was saved */
  saved: string
}

function isRecord(v: unknown): v is HingeRecord {
  const r = v as HingeRecord
  return (
    !!r &&
    typeof r.id === 'string' &&
    typeof r.material === 'string' &&
    [r.thickness, r.spacing, r.cut, r.bridge, r.radius].every((n) => Number.isFinite(n)) &&
    r.thickness > 0 &&
    r.spacing > 0 &&
    r.cut > 0 &&
    r.bridge > 0
  )
}

/** Read the hinges file. Entries that make no sense are dropped; a broken file gives an empty list. */
export function parseHinges(text: string | null): HingeRecord[] {
  if (!text) return []
  try {
    const parsed = JSON.parse(text) as { hinges?: unknown[] }
    if (!Array.isArray(parsed.hinges)) return []
    return parsed.hinges.filter(isRecord).map((r) => ({ ...r, note: typeof r.note === 'string' ? r.note : '', saved: typeof r.saved === 'string' ? r.saved : '' }))
  } catch {
    return []
  }
}

export function serializeHinges(list: HingeRecord[]): string {
  return JSON.stringify({ version: 1, hinges: list }, null, 2)
}

/** Add a hinge, or replace the one for the same material, thickness and pattern. Sorted by material, then thickness. */
export function upsertHinge(list: HingeRecord[], entry: Omit<HingeRecord, 'id'>, newId: string): HingeRecord[] {
  const clean = { ...entry, material: entry.material.trim() }
  const same = (r: HingeRecord): boolean =>
    r.material.toLowerCase() === clean.material.toLowerCase() &&
    Math.abs(r.thickness - clean.thickness) < 0.005 &&
    Math.abs(r.spacing - clean.spacing) < 0.005 &&
    Math.abs(r.cut - clean.cut) < 0.005 &&
    Math.abs(r.bridge - clean.bridge) < 0.005
  const existing = list.find(same)
  const next = existing ? list.map((r) => (r === existing ? { ...clean, id: existing.id } : r)) : [...list, { ...clean, id: newId }]
  return next.sort((a, b) => a.material.localeCompare(b.material) || a.thickness - b.thickness || a.spacing - b.spacing)
}
