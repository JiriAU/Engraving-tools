/**
 * Mandalas by symmetry: a motif repeated round a centre, ring after ring.
 * Each ring takes one shape (a petal, a leaf, a drop, a dot, a diamond, a
 * circle, or a motif of your own from a file), a count, a distance from the
 * centre and a size. A motif can lean, and be paired with its mirror image.
 *
 * Distances and sizes are shares of the radius, so a mandala keeps its look
 * at any size. The centre of the mandala is at (radius, radius).
 */

import { type Pt, type Seg, type Subpath, lineSeg, mapSubpath } from '../bezier/cubic'
import { hash01 } from '../random'
import { type Region, circle, regionBounds, regionOf, subtract, unite } from '../shape/region'
import type { ArtDraft } from './output'

export type MotifShape = 'petal' | 'leaf' | 'drop' | 'dot' | 'diamond' | 'circle' | 'own'

export const MOTIF_SHAPES: MotifShape[] = ['petal', 'leaf', 'drop', 'dot', 'diamond', 'circle', 'own']

export interface MandalaRing {
  shape: MotifShape
  /** copies round the centre; a circle ignores it */
  count: number
  /** where the inner end of the motif lies, as a share of the radius */
  at: number
  /** the motif's length along the radius, as a share of the radius; for a circle, the thickness of its line */
  length: number
  /** the motif's width as a share of its length; for a motif of your own, 1 keeps it as drawn */
  width: number
  /** the turn of the whole ring, as a share of the step between copies: 0.5 sets the copies between those of a ring with the same count */
  turn: number
  /** how far each motif leans, in degrees */
  tilt: number
  /** each motif is paired with its mirror image, leaning the other way */
  mirror: boolean
}

export interface MandalaInput {
  diameter: number
  rings: MandalaRing[]
  /** a filled disc in the middle, as a share of the diameter; 0 for none */
  centre: number
  /** a ring round the outside, its thickness as a share of the radius; 0 for none */
  border: number
  /**
   * A motif of your own, as an outline: it is laid with its top pointing out
   * from the centre. Null when there is none.
   */
  own: Region | null
}

/** More copies than this, all told, would take long and say little. */
export const MOST_MOTIFS = 2000

const KAPPA = 0.5522847498307936

/** Built-in motifs in a frame of their own: x across from -w/2 to w/2, y from 0 (the inner end) to 1 (the outer end). */
function builtIn(shape: MotifShape, w: number): Subpath[] {
  const h = w / 2
  const closedPath = (segs: Seg[], start: Pt): Subpath => ({ start, segs, closed: true })
  switch (shape) {
    case 'petal': {
      // pointed at the centre, round at the outer end
      const r = Math.min(h, 0.5)
      const y = 1 - r
      const k = r * KAPPA
      return [
        closedPath(
          [
            { c1: { x: h * 0.45, y: y * 0.12 }, c2: { x: h, y: y * 0.45 }, p: { x: h, y } },
            { c1: { x: h, y: y + k }, c2: { x: k * (h / r), y: 1 }, p: { x: 0, y: 1 } },
            { c1: { x: -k * (h / r), y: 1 }, c2: { x: -h, y: y + k }, p: { x: -h, y } },
            { c1: { x: -h, y: y * 0.45 }, c2: { x: -h * 0.45, y: y * 0.12 }, p: { x: 0, y: 0 } }
          ],
          { x: 0, y: 0 }
        )
      ]
    }
    case 'drop':
      return builtIn('petal', w).map((sp) => mapSubpath(sp, (p) => ({ x: p.x, y: 1 - p.y })))
    case 'leaf': {
      // pointed at both ends: the curve's widest point is three quarters of its control points' reach
      const a = (4 / 3) * h
      return [
        closedPath(
          [
            { c1: { x: a, y: 0.2 }, c2: { x: a, y: 0.8 }, p: { x: 0, y: 1 } },
            { c1: { x: -a, y: 0.8 }, c2: { x: -a, y: 0.2 }, p: { x: 0, y: 0 } }
          ],
          { x: 0, y: 0 }
        )
      ]
    }
    case 'dot': {
      const kx = h * KAPPA
      const ky = 0.5 * KAPPA
      return [
        closedPath(
          [
            { c1: { x: kx, y: 0 }, c2: { x: h, y: 0.5 - ky }, p: { x: h, y: 0.5 } },
            { c1: { x: h, y: 0.5 + ky }, c2: { x: kx, y: 1 }, p: { x: 0, y: 1 } },
            { c1: { x: -kx, y: 1 }, c2: { x: -h, y: 0.5 + ky }, p: { x: -h, y: 0.5 } },
            { c1: { x: -h, y: 0.5 - ky }, c2: { x: -kx, y: 0 }, p: { x: 0, y: 0 } }
          ],
          { x: 0, y: 0 }
        )
      ]
    }
    case 'diamond': {
      const pts = [
        { x: 0, y: 0 },
        { x: h, y: 0.5 },
        { x: 0, y: 1 },
        { x: -h, y: 0.5 }
      ]
      return [{ start: pts[0], segs: pts.slice(1).map((p, i) => lineSeg(pts[i], p)), closed: true }]
    }
    default:
      return []
  }
}

/**
 * A motif of your own in the motifs' frame: its height becomes 1, its top
 * the outer end, centred across. Takes the outline as found in the file.
 */
export function ownMotif(region: Region): Region {
  const box = regionBounds(region)
  if (!box || !(box.height > 0) || !(box.width > 0)) return []
  const cx = box.x + box.width / 2
  const bottom = box.y + box.height
  return region.map((ring) => ring.map((p) => ({ x: (p.x - cx) / box.height, y: (bottom - p.y) / box.height })))
}

/** Lays a point of the motifs' frame at its place in the mandala. */
function placer(centre: Pt, radius: number, angle: number, ring: MandalaRing, flip: boolean): (p: Pt) => Pt {
  const length = ring.length * radius
  const across = ring.shape === 'own' ? length * ring.width : length
  const lean = (((flip ? -1 : 1) * ring.tilt) * Math.PI) / 180
  const cl = Math.cos(lean)
  const sl = Math.sin(lean)
  // the radial direction, clockwise from the top, and the direction across it
  const u = { x: Math.sin(angle), y: -Math.cos(angle) }
  const v = { x: Math.cos(angle), y: Math.sin(angle) }
  const r0 = ring.at * radius
  return (p) => {
    const x0 = (flip ? -p.x : p.x) * across
    const y0 = (p.y - 0.5) * length
    // lean about the motif's own middle
    const x = x0 * cl - y0 * sl
    const y = x0 * sl + y0 * cl + length / 2
    return { x: centre.x + (r0 + y) * u.x + x * v.x, y: centre.y + (r0 + y) * u.y + x * v.y }
  }
}

/** The mandala as filled shapes. Throws, in words for the user, when it cannot be made. */
export function mandala(input: MandalaInput): ArtDraft {
  const radius = input.diameter / 2
  if (!(radius > 0)) throw new Error('The mandala needs a size.')
  const total = input.rings.reduce((n, r) => n + (r.shape === 'circle' ? 0 : Math.max(1, Math.round(r.count)) * (r.mirror ? 2 : 1)), 0)
  if (total > MOST_MOTIFS) throw new Error(`That makes ${total} motifs. ${MOST_MOTIFS} is the most: use fewer copies or fewer rings.`)
  const centre = { x: radius, y: radius }
  const parts: Region[] = []
  for (const ring of input.rings) {
    if (!(ring.length > 0)) continue
    if (ring.shape === 'circle') {
      const inner = ring.at * radius
      const outer = (ring.at + ring.length) * radius
      parts.push(inner > 0 ? subtract([circle(centre.x, centre.y, outer)], [circle(centre.x, centre.y, inner)]) : [circle(centre.x, centre.y, outer)])
      continue
    }
    const own = ring.shape === 'own' ? input.own : null
    if (ring.shape === 'own' && (!own || own.length === 0)) continue
    const shape = ring.shape === 'own' ? [] : builtIn(ring.shape, Math.max(0.02, ring.width))
    const count = Math.max(1, Math.round(ring.count))
    // mirror images run the other way round, so they are joined apart from the rest and then added
    for (const flip of ring.mirror ? [false, true] : [false]) {
      const subpaths: Subpath[] = []
      const rings: Region = []
      for (let k = 0; k < count; k++) {
        const place = placer(centre, radius, (2 * Math.PI * (k + ring.turn)) / count, ring, flip)
        if (own) for (const r of own) rings.push(r.map(place))
        else for (const sp of shape) subpaths.push(mapSubpath(sp, place))
      }
      parts.push(own ? unite(rings) : regionOf(subpaths))
    }
  }
  if (input.centre > 0) parts.push([circle(centre.x, centre.y, (input.centre * input.diameter) / 2)])
  if (input.border > 0) {
    const inner = radius * (1 - Math.min(1, input.border))
    parts.push(inner > 0 ? subtract([circle(centre.x, centre.y, radius)], [circle(centre.x, centre.y, inner)]) : [circle(centre.x, centre.y, radius)])
  }
  const region = unite(...parts)
  if (region.length === 0) throw new Error('Nothing to draw: give a ring a size, or open a motif.')
  return { region, bounds: regionBounds(region) ?? { x: 0, y: 0, width: input.diameter, height: input.diameter } }
}

const SHAPES_FOR_SEED: MotifShape[] = ['petal', 'leaf', 'drop', 'dot', 'diamond']
/** where along its length each built-in shape is widest */
const WIDEST: Partial<Record<MotifShape, number>> = { petal: 0.75, leaf: 0.5, drop: 0.25, dot: 0.5, diamond: 0.5 }

/**
 * Rings for a mandala made from a number: the same number gives the same
 * mandala. Rings of the built-in shapes from the middle out, all sharing one
 * symmetry, each shape as wide as fills most of the room beside it, with now
 * and then a thin circle between two rings.
 */
export function mandalaFromSeed(seed: number): { rings: MandalaRing[]; centre: number; border: number } {
  const pick = (index: number, channel: number): number => hash01(seed, index, channel)
  const base = [8, 12, 12, 16, 10][Math.floor(pick(0, 0) * 5)]
  const centre = 0.08 + pick(0, 1) * 0.08
  const border = pick(0, 2) < 0.6 ? 0.015 : 0
  const end = 1 - border - 0.02
  const rings: MandalaRing[] = []
  let at = centre + 0.03
  let lastTurn = 0.5
  for (let i = 1; i <= 8 && at < end - 0.08; i++) {
    if (i > 1 && pick(i, 0) < 0.25) {
      // a thin circle between two rings
      const thick = 0.012 + pick(i, 1) * 0.01
      rings.push({ shape: 'circle', count: 1, at: +at.toFixed(3), length: +thick.toFixed(3), width: 1, turn: 0, tilt: 0, mirror: false })
      at += thick + 0.025
      continue
    }
    const shape = SHAPES_FOR_SEED[Math.floor(pick(i, 2) * SHAPES_FOR_SEED.length)]
    const length = Math.min(end - at, 0.12 + pick(i, 3) * 0.12)
    const lean = (shape === 'leaf' || shape === 'petal') && pick(i, 4) < 0.2
    const widest = at + length * (WIDEST[shape] ?? 0.5)
    // more copies further out, so that the shapes keep about the same size
    let count = base
    while (count < 96 && (2 * Math.PI * widest) / count > length * 1.1) count *= 2
    const room = (2 * Math.PI * widest) / count / (lean ? 2 : 1)
    const width = Math.min(0.95, Math.max(0.15, (room * (0.6 + pick(i, 5) * 0.3)) / length))
    lastTurn = lastTurn === 0 ? 0.5 : 0
    rings.push({ shape, count, at: +at.toFixed(3), length: +length.toFixed(3), width: +width.toFixed(2), turn: lastTurn, tilt: lean ? 30 : 0, mirror: lean })
    at += length + 0.015 + pick(i, 6) * 0.03
  }
  return { rings, centre: +centre.toFixed(3), border }
}
