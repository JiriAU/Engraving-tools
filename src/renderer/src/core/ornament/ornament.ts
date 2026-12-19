/**
 * Cross-slot ornaments: one shape cut twice, each with a half slot down its
 * middle, that slot together at right angles into a 3D tree, star or bauble.
 * The first piece is slotted from the top down to the middle of the shape,
 * the second from the bottom up to it.
 *
 * Shapes are in millimetres, y downward, their top left at 0, 0.
 */

import type { Pt } from '../bezier/cubic'
import { type Region, type Ring, circle, grow, piecesOf, regionArea, regionBounds, ringContains, subtract, unite } from '../shape/region'
import type { Rect } from '../svg/types'

export type OrnamentShape = 'tree' | 'star' | 'bauble' | 'heart'

/** A built-in shape `height` tall, standing on y = height. */
export function builtInShape(shape: OrnamentShape, height: number): Region {
  const h = height
  if (shape === 'tree') {
    // three tiers and a trunk
    const w = h * 0.72
    const trunkH = h * 0.12
    const trunkW = w * 0.16
    const body = h - trunkH
    const tiers: Ring[] = []
    const tops = [0, 0.28, 0.52]
    const bottoms = [0.42, 0.7, 1]
    const widths = [0.55, 0.8, 1]
    for (let i = 0; i < 3; i++) {
      const y0 = tops[i] * body
      const y1 = bottoms[i] * body
      const half = (widths[i] * w) / 2
      tiers.push([
        { x: w / 2, y: y0 },
        { x: w / 2 + half, y: y1 },
        { x: w / 2 - half, y: y1 }
      ])
    }
    const trunk: Ring = [
      { x: w / 2 - trunkW / 2, y: body - 1 },
      { x: w / 2 + trunkW / 2, y: body - 1 },
      { x: w / 2 + trunkW / 2, y: h },
      { x: w / 2 - trunkW / 2, y: h }
    ]
    return unite(...tiers.map((t) => [t]), [trunk])
  }
  if (shape === 'star') {
    // five points, two of them standing on the ground
    const pts: Ring = []
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const r = i % 2 === 0 ? 1 : 0.45
      pts.push({ x: r * Math.cos(a), y: r * Math.sin(a) })
    }
    const b = regionBounds([pts])!
    const k = h / b.height
    return [pts.map((p) => ({ x: (p.x - b.x) * k, y: (p.y - b.y) * k }))]
  }
  if (shape === 'bauble') {
    // a ball with a cap on top
    const r = h * 0.42
    const capW = r * 0.55
    const capH = h - 2 * r
    const cx = r
    const ball = circle(cx, capH + r, r, 0.02)
    const cap: Ring = [
      { x: cx - capW / 2, y: 0 },
      { x: cx + capW / 2, y: 0 },
      { x: cx + capW / 2, y: capH + r * 0.1 },
      { x: cx - capW / 2, y: capH + r * 0.1 }
    ]
    return unite([ball], [cap])
  }
  // a heart, its point down
  const pts: Ring = []
  for (let i = 0; i < 240; i++) {
    const t = (i / 240) * 2 * Math.PI
    pts.push({ x: 16 * Math.sin(t) ** 3, y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) })
  }
  const b = regionBounds([pts])!
  const k = h / b.height
  return [pts.map((p) => ({ x: (p.x - b.x) * k, y: (p.y - b.y) * k }))]
}

export interface OrnamentOptions {
  thickness: number
  kerf: number
  /** play in the slots; negative for a press fit */
  fit: number
  /** a tab with a hole on top of the second piece, to hang it by */
  hanger: boolean
  /** diameter of the hanger's hole */
  hole: number
  /** the least material to leave beside a slot */
  wall: number
}

export const ORNAMENT_DEFAULTS: OrnamentOptions = { thickness: 3, kerf: 0.15, fit: 0.05, hanger: true, hole: 3, wall: 3 }

export interface OrnamentPiece {
  name: string
  /** the piece with its slot, as it should come out */
  shape: Region
  /** the line to cut on, grown by half the kerf */
  cut: Region
  /** from the slot's open end to its closed end */
  slot: { x: number; from: number; to: number; width: number }
}

export interface Ornament {
  pieces: [OrnamentPiece, OrnamentPiece]
  /** the centre line the slots run down */
  middle: number
  /** where the slots meet */
  meet: number
  top: number
  bottom: number
  bounds: Rect
  /** whether it stands: the width of its foot */
  foot: number
  warnings: string[]
}

/** Where a vertical line crosses a region: the spans along it that are inside, top to bottom. */
function spansAt(region: Region, x: number, top: number, bottom: number, step = 0.05): [number, number][] {
  const spans: [number, number][] = []
  let start: number | null = null
  const inside = (y: number): boolean => region.reduce((n, ring) => n + (ringContains(ring, { x, y }) ? 1 : 0), 0) % 2 === 1
  for (let y = top; y <= bottom + step; y += step) {
    const on = y <= bottom && inside(y)
    if (on && start === null) start = y
    if (!on && start !== null) {
      spans.push([start, y - step])
      start = null
    }
  }
  return spans
}

/** The width of a region along its lowest millimetre: what it stands on. */
function footWidth(region: Region, bottom: number): number {
  let minX = Infinity
  let maxX = -Infinity
  for (const ring of region)
    for (const p of ring)
      if (p.y >= bottom - 1) {
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
      }
  return maxX > minX ? maxX - minX : 0
}

export function makeOrnament(outline: Region, o: OrnamentOptions): Ornament {
  const shape = unite(outline)
  const b = regionBounds(shape)
  if (!b || regionArea(shape) <= 0) throw new Error('The shape is empty.')
  if (piecesOf(shape).length > 1) throw new Error('The shape is in several parts: it has to be one piece.')
  if (!(o.thickness > 0)) throw new Error('Give the thickness of the material.')
  const warnings: string[] = []
  const middle = b.x + b.width / 2
  // the material along the centre line, from its top to its bottom
  const spans = spansAt(shape, middle, b.y, b.y + b.height)
  if (spans.length === 0) throw new Error('The middle of the shape is empty: the slots have nothing to run down.')
  const top = spans[0][0]
  const bottom = spans[spans.length - 1][1]
  if (spans.length > 1) warnings.push('The middle line crosses a gap in the shape: the slots run through it.')
  const meet = (top + bottom) / 2
  // drawn narrower by the kerf, which the laser takes away again
  const width = o.thickness + o.fit
  const drawn = Math.max(0.1, width - o.kerf)
  const far = 2 * b.height
  const slotRect = (y0: number, y1: number, w: number): Region => [
    [
      { x: middle - w / 2, y: Math.min(y0, y1) },
      { x: middle + w / 2, y: Math.min(y0, y1) },
      { x: middle + w / 2, y: Math.max(y0, y1) },
      { x: middle - w / 2, y: Math.max(y0, y1) }
    ]
  ]
  const fromTop = subtract(shape, slotRect(b.y - far, meet, width))
  let fromBottom = subtract(shape, slotRect(meet, b.y + b.height + far, width))
  if (o.hanger) {
    // a round tab above the second piece, with a hole: the first piece's halves stand beside it lower down
    const r = Math.max(o.hole / 2 + 2.5, 4)
    const cy = top - r * 0.6
    const tab = unite([circle(middle, cy, r, 0.02)], slotRect(cy, top + 2, Math.min(r * 1.4, b.width)))
    fromBottom = subtract(unite(fromBottom, tab), [circle(middle, cy, o.hole / 2, 0.02)])
  }
  const cutOf = (region: Region, y0: number, y1: number): Region => {
    // the outline grows by half the kerf, but the slot is drawn at its own width
    const grown = grow(region, o.kerf / 2)
    return subtract(grown, slotRect(y0, y1, drawn))
  }
  const pieces: [OrnamentPiece, OrnamentPiece] = [
    { name: 'slotted from the top', shape: fromTop, cut: cutOf(fromTop, b.y - far, meet), slot: { x: middle, from: top, to: meet, width } },
    { name: 'slotted from the bottom', shape: fromBottom, cut: cutOf(fromBottom, meet, b.y + b.height + far), slot: { x: middle, from: bottom, to: meet, width } }
  ]
  for (const p of pieces) if (piecesOf(p.shape).length > 1) warnings.push(`The piece ${p.name} falls apart at its slot: the shape is too narrow there.`)
  // material beside the slots
  const narrow = narrowBeside(shape, middle, width / 2 + o.wall, top, bottom, Math.max(3 * o.thickness, 0.15 * (bottom - top)))
  if (narrow !== null) warnings.push(`The shape is narrower than ${o.wall} mm beside the slot ${narrow < meet ? 'near the top' : 'near the bottom'}: it may break when slotted together.`)
  if (bottom - top < 4 * o.thickness) warnings.push('The shape is short for the thickness: the slots hold little.')
  const foot = footWidth(shape, b.y + b.height)
  const all = unite(...pieces.map((p) => p.cut))
  return { pieces, middle, meet, top, bottom, bounds: regionBounds(all) ?? b, foot, warnings }
}

/**
 * Where the shape is narrower than `reach` either side of the middle along the slots, if that runs
 * for more than `allow` mm in all (a pointed top is always narrow for a little way): the first such height, or null.
 */
function narrowBeside(shape: Region, middle: number, reach: number, top: number, bottom: number, allow: number): number | null {
  const inside = (p: Pt): boolean => shape.reduce((n, ring) => n + (ringContains(ring, p) ? 1 : 0), 0) % 2 === 1
  let first: number | null = null
  let length = 0
  const step = 0.5
  for (let y = top + step / 2; y <= bottom; y += step) {
    if (!inside({ x: middle - reach, y }) || !inside({ x: middle + reach, y })) {
      first ??= y
      length += step
    }
  }
  return length > allow ? first : null
}

/** The two pieces standing crossed, for the 3D view: faces y upward, the first piece across x, the second across y. */
export function assembleOrnament(orn: Ornament, t: number): { face: Region; origin: [number, number, number]; u: [number, number, number]; v: [number, number, number]; w: [number, number, number] }[] {
  const b = regionBounds(unite(orn.pieces[0].shape, orn.pieces[1].shape))!
  const base = b.y + b.height
  // turned upside down, so each ring runs the other way round to stay an outline or a hole
  const up = (region: Region): Region => region.map((ring) => ring.map((p) => ({ x: p.x - orn.middle, y: base - p.y })).reverse())
  return [
    { face: up(orn.pieces[0].shape), origin: [0, -t / 2, 0], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] },
    { face: up(orn.pieces[1].shape), origin: [-t / 2, 0, 0], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] }
  ]
}
