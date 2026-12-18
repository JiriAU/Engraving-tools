/**
 * Celtic knotwork: a plait of bands that pass over and under each other in
 * turn, as a rectangle or bent round into a ring.
 *
 * The plait is drawn on a grid counted in half cells. Bands cross at the
 * points whose two counts add up to an odd number, running on the slant
 * from one crossing to the next; at the edge a band turns back in. Along
 * every band the crossings go over, under, over, under. A band that goes
 * under stops short of the one on top by the gap, which is what makes the
 * knot read as woven.
 *
 * Millimetres, y downward. A ring is centred at (radius, radius).
 */

import type { Pt } from '../bezier/cubic'
import { type Region, strokeAll, strokeRegion, subtract, unite } from '../shape/region'
import type { ArtDraft } from './output'

export type KnotShape = 'panel' | 'ring'

export interface KnotInput {
  shape: KnotShape
  /** panel: cells across; ring: cells round */
  columns: number
  /** cells down a panel, or across the band of a ring */
  rows: number
  /** panel: the width over everything; the height follows, with square cells */
  width: number
  /** ring: the diameter over everything, and that of the hole in the middle */
  diameter: number
  inner: number
  /** how wide a band is, as a share of the room between two bands side by side */
  band: number
  /** the clear room either side of a band where another passes under it */
  gap: number
}

/** More crossings than this take long to draw. */
export const MOST_CROSSINGS = 4000
/** points along each piece of curve from one grid point to the next */
const SAMPLES = 24

interface GridPoint {
  /** half cells, along (x) and across (y); x keeps counting past a full turn of a ring */
  x: number
  y: number
  /** at a crossing, whether this band goes over; null where it turns at the edge */
  over: boolean | null
}

export interface Knot {
  /** each band's centre line in grid counts, a closed loop */
  strands: GridPoint[][]
}

/** The bands of a plait `columns` x `rows` cells; `round` joins its left and right edges. */
export function plait(columns: number, rows: number, round: boolean): Knot {
  const W = 2 * columns
  const H = 2 * rows
  const seen = new Set<string>()
  const strands: GridPoint[][] = []
  const wrap = (x: number): number => (round ? ((x % W) + W) % W : x)
  const overAt = (x: number, t: number): boolean => (wrap(x) + (t > 0 ? 0 : 1)) % 2 === 0
  for (let y0 = 1; y0 < H; y0++) {
    for (let x0 = round ? 0 : 1; x0 < W; x0++) {
      if ((x0 + y0) % 2 === 0) continue
      for (const t of [1, -1]) {
        if (seen.has(`${x0},${y0},${t}`)) continue
        const strand: GridPoint[] = []
        let x = x0
        let y = y0
        let dx = 1
        let dy = t
        do {
          const edge = y === 0 || y === H || (!round && (x === 0 || x === W))
          if (edge) {
            strand.push({ x, y, over: null })
            if (y === 0 || y === H) dy = -dy
            else dx = -dx
          } else {
            const type = dx * dy
            seen.add(`${wrap(x)},${y},${type}`)
            strand.push({ x, y, over: overAt(x, type) })
          }
          x += dx
          y += dy
        } while (!(wrap(x) === x0 && y === y0 && dx === 1 && dy === t) && strand.length <= 4 * W * H + 8)
        strands.push(strand)
      }
    }
  }
  return { strands }
}

/** A closed smooth line through the points (Catmull-Rom), sampled; `drift` is how far x has moved after one time round. */
function smooth(points: GridPoint[], drift: number): Pt[] {
  const n = points.length
  const at = (i: number): Pt => {
    const k = Math.floor(i / n)
    const p = points[((i % n) + n) % n]
    return { x: p.x + k * drift, y: p.y }
  }
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    for (let k = 0; k < SAMPLES; k++) {
      const t = k / SAMPLES
      const u = 1 - t
      out.push({
        x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x,
        y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y
      })
    }
  }
  return out
}

/** The part of a closed line within a distance either way of one of its points, measured along it. */
function around(line: Pt[], index: number, reach: number): Pt[] {
  const n = line.length
  const walk = (dir: 1 | -1): Pt[] => {
    const pts: Pt[] = []
    let left = reach
    let i = index
    for (let guard = 0; guard < n; guard++) {
      const a = line[((i % n) + n) % n]
      const b = line[(((i + dir) % n) + n) % n]
      const d = Math.hypot(b.x - a.x, b.y - a.y)
      if (d >= left) {
        const f = d > 0 ? left / d : 0
        pts.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
        break
      }
      pts.push(b)
      left -= d
      i += dir
    }
    return pts
  }
  return [...walk(-1).reverse(), line[index], ...walk(1)]
}

export interface KnotDrawing extends ArtDraft {
  region: Region
  strands: number
  crossings: number
  /** the width of a band, and the room from one band to the next beside it */
  band: number
  pitch: number
}

export function knot(input: KnotInput): KnotDrawing {
  const columns = Math.round(input.columns)
  const rows = Math.round(input.rows)
  const ring = input.shape === 'ring'
  if (!(rows >= 1) || !(columns >= (ring ? 2 : 1))) throw new Error(ring ? 'A ring needs at least 2 cells round and 1 across.' : 'A knot needs at least 1 cell each way.')
  const crossings = 2 * columns * rows - columns - (ring ? 0 : rows)
  if (crossings > MOST_CROSSINGS) throw new Error(`That is ${crossings} crossings. ${MOST_CROSSINGS} is the most.`)
  const share = Math.min(0.9, Math.max(0.05, input.band))
  const k = share * Math.SQRT2
  const W = 2 * columns
  const H = 2 * rows

  let toMm: (p: Pt) => Pt
  let band: number
  let pitch: number
  let bounds: { x: number; y: number; width: number; height: number }
  if (ring) {
    const A = input.diameter / 2
    const B = input.inner / 2
    if (!(A > 0) || !(B >= 0) || !(B < A)) throw new Error('The hole in the middle has to be smaller than the ring.')
    // the band's width follows the smaller of the cell's two sides, across the ring and round it
    const across = (A - B) / (H + k)
    const round = (Math.PI * (A + B)) / W
    const cell = Math.min(across, round)
    band = k * cell
    pitch = cell * Math.SQRT2
    const rOut = A - band / 2
    const rIn = B + band / 2
    if (!(rOut > rIn)) throw new Error('The ring is too narrow for its bands.')
    toMm = (p) => {
      const a = (2 * Math.PI * p.x) / W
      const r = rIn + (p.y / H) * (rOut - rIn)
      return { x: A + r * Math.sin(a), y: A - r * Math.cos(a) }
    }
    bounds = { x: 0, y: 0, width: 2 * A, height: 2 * A }
  } else {
    if (!(input.width > 0)) throw new Error('The knot needs a size.')
    const cell = input.width / (W + k)
    band = k * cell
    pitch = cell * Math.SQRT2
    const m = band / 2
    toMm = (p) => ({ x: m + p.x * cell, y: m + p.y * cell })
    bounds = { x: 0, y: 0, width: input.width, height: H * cell + band }
  }
  const gap = Math.max(0, input.gap)
  const held = band / 2 + gap + 0.05 * pitch
  const reach = held + 0.1 * pitch
  if (reach > 0.75 * pitch) throw new Error('The gaps are too wide for bands this close together. Make the gaps or the bands narrower.')

  const { strands } = plait(columns, rows, ring)
  const lines: Pt[][] = []
  const tops: Pt[][] = []
  const cuts: Region = []
  for (const strand of strands) {
    // round a ring every band runs the same way, and comes back to its start a whole number of turns further on
    const drift = ring ? strand[strand.length - 1].x + 1 - strand[0].x : 0
    const line = smooth(strand, drift).map(toMm)
    lines.push(line)
    strand.forEach((p, i) => {
      if (p.over !== true) return
      tops.push(around(line, i * SAMPLES, reach))
      // the room cleared round the band on top, where the other band passes under it
      cuts.push(...strokeRegion(around(line, i * SAMPLES, held), false, band + 2 * gap))
    })
  }
  const bands = strokeAll(lines, true, band, 'round')
  const region = unite(subtract(bands, unite(cuts)), strokeAll(tops, false, band, 'round', false))
  return { region, strands: strands.length, crossings, band, pitch, bounds }
}
