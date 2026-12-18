/**
 * The outlines a tag, sign or patch can have. Each is drawn in millimetres
 * with its box starting at (0, 0).
 */

import { type Pt, type Subpath, lineSeg, mapSubpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, circle, grow, regionBounds, regionOf, unite, withoutHoles } from '../shape/region'
import { ellipsePath, rectPath } from '../svg/shapes'

export type TagShapeKind = 'rect' | 'rounded' | 'circle' | 'oval' | 'shield' | 'bone' | 'outline'

export const SHAPE_LABELS: Record<TagShapeKind, string> = {
  rect: 'Rectangle',
  rounded: 'Rounded rectangle',
  circle: 'Circle',
  oval: 'Oval',
  shield: 'Shield',
  bone: 'Bone',
  outline: 'My own outline'
}

export interface TagShape {
  kind: TagShapeKind
  width: number
  /** not used for a circle, and worked out from the width for an own outline */
  height: number
  /** corner radius of a rounded rectangle */
  radius: number
}

export interface TagOutline {
  width: number
  height: number
  /** the edge of the tag as smooth curves, for the cut line */
  curves: Subpath[]
  /** the same edge as polygons, for the shape maths */
  region: Region
}

/** A shield in a box one unit wide and high: flat on top, straight sides, curving to a point. */
function shieldPath(w: number, h: number): Subpath[] {
  const p = (x: number, y: number): Pt => ({ x: x * w, y: y * h })
  const start = p(0, 0)
  return [
    {
      start,
      segs: [
        lineSeg(start, p(1, 0)),
        lineSeg(p(1, 0), p(1, 0.42)),
        { c1: p(1, 0.72), c2: p(0.78, 0.9), p: p(0.5, 1) },
        { c1: p(0.22, 0.9), c2: p(0, 0.72), p: p(0, 0.42) }
      ],
      closed: true
    }
  ]
}

/** A dog bone: a bar with two round knobs at each end, the notches between them rounded. */
function boneRegion(w: number, h: number): Region {
  const r = Math.min(h * 0.29, w * 0.2)
  const bar = Math.min(h * 0.5, h - 2 * r * 0.8)
  const top = (h - bar) / 2
  const knobs = [circle(r, r, r), circle(r, h - r, r), circle(w - r, r, r), circle(w - r, h - r, r)]
  const middle = regionOf(rectPath(r, top, w - 2 * r, bar))
  // closing (grow, then shrink back) rounds the sharp notches where the knobs meet the bar and each other
  const soften = r * 0.35
  return grow(grow(unite(middle, ...knobs.map((k) => [k])), soften), -soften)
}

/**
 * The outline of a tag. `own` is the user's drawn outline, at any size; it is
 * scaled to the width asked for and its height follows.
 */
export function tagOutline(shape: TagShape, own: Subpath[] | null = null): TagOutline {
  const w = shape.width
  if (!(w > 0)) throw new Error('Enter the width of the tag.')
  if (shape.kind === 'outline') {
    if (!own || own.length === 0) throw new Error('Open a file with your outline first.')
    const solid = withoutHoles(regionOf(own))
    const box = regionBounds(solid)
    if (!box || !(box.width > 0) || !(box.height > 0)) throw new Error('Nothing is drawn in that outline file.')
    const k = w / box.width
    // scale the curves first and flatten after, so a small drawing made large stays smooth
    const scaled = own.map((sp) => mapSubpath(sp, (p) => ({ x: (p.x - box.x) * k, y: (p.y - box.y) * k })))
    const region = withoutHoles(regionOf(scaled))
    return { width: w, height: box.height * k, curves: regionToCurves(region), region }
  }
  const h = shape.kind === 'circle' ? w : shape.height
  if (!(h > 0)) throw new Error('Enter the height of the tag.')
  if (shape.kind === 'bone') {
    const region = boneRegion(w, h)
    return { width: w, height: h, curves: regionToCurves(region), region }
  }
  let curves: Subpath[]
  if (shape.kind === 'rect') curves = rectPath(0, 0, w, h)
  else if (shape.kind === 'rounded') curves = rectPath(0, 0, w, h, Math.max(0, shape.radius), Math.max(0, shape.radius))
  else if (shape.kind === 'shield') curves = shieldPath(w, h)
  else curves = ellipsePath(w / 2, h / 2, w / 2, h / 2)
  return { width: w, height: h, curves, region: regionOf(curves) }
}

export interface Span {
  from: number
  to: number
}

/** The stretches of a region that a line crosses: a horizontal line at height `at`, or a vertical one at `at` across. */
export function spans(region: Region, at: number, vertical: boolean): Span[] {
  const hits: number[] = []
  for (const ring of region) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const a0 = vertical ? a.x : a.y
      const b0 = vertical ? b.x : b.y
      // half-open, so a line through a corner counts it once
      if (a0 <= at === b0 <= at) continue
      const t = (at - a0) / (b0 - a0)
      hits.push(vertical ? a.y + (b.y - a.y) * t : a.x + (b.x - a.x) * t)
    }
  }
  hits.sort((p, q) => p - q)
  const out: Span[] = []
  for (let i = 0; i + 1 < hits.length; i += 2) out.push({ from: hits[i], to: hits[i + 1] })
  return out
}

/** The stretch of a region that a horizontal line at `y` crosses and that holds `x`, or null when `x` is outside it there. */
export function spanAcross(region: Region, y: number, x: number): Span | null {
  return spans(region, y, false).find((s) => x >= s.from && x <= s.to) ?? null
}

/** The stretch of a region that a vertical line at `x` crosses and that holds `y`, or null when `y` is outside it there. */
export function spanDown(region: Region, x: number, y: number): Span | null {
  return spans(region, x, true).find((s) => y >= s.from && y <= s.to) ?? null
}

/** The point of a region's edge nearest to `p`, or `p` itself when it is inside. Null for an empty region. */
export function nearestInside(region: Region, p: Pt): Pt | null {
  if (region.length === 0) return null
  if (spanAcross(region, p.y, p.x)) return p
  let best: Pt | null = null
  let bestD = Infinity
  for (const ring of region) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = dx * dx + dy * dy
      const t = len > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
      const q = { x: a.x + dx * t, y: a.y + dy * t }
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
      if (d < bestD) {
        bestD = d
        best = q
      }
    }
  }
  return best
}
