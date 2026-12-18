/**
 * Regions: flat shapes as closed rings of straight segments, which is what
 * growing, shrinking and joining shapes need. Curves are cut into short
 * straight pieces on the way in. Outer rings and holes are told apart by the
 * direction they run, as the Clipper library returns them.
 *
 * This is the one place that knows about Clipper. Everything that offsets or
 * joins shapes (cut outlines, inlays, stencil bridges, layers) goes through it.
 */

import { ClipType, EndType, FillRule, JoinType, areaD, booleanOpD, inflatePathsD } from 'clipper2-ts'
import { type Pt, type Subpath, cubicsOf, evalCubic, lineSeg } from '../bezier/cubic'
import { applyMatrix } from '../svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type Ring = Pt[]
/** Rings that together bound an area: outer rings, and holes running the other way. */
export type Region = Ring[]

/** Clipper works in whole numbers; this many decimals of a millimetre are kept. */
const PRECISION = 3
/** How far a straight piece may stray from the true curve, in millimetres. */
export const CURVE_TOLERANCE = 0.02

/** A subpath as a run of points, its curves cut finely enough to stay within the tolerance. */
export function flattenSubpath(sp: Subpath, tolerance = CURVE_TOLERANCE): Pt[] {
  const out: Pt[] = [{ x: sp.start.x, y: sp.start.y }]
  for (const c of cubicsOf(sp)) {
    // Wang's bound on the pieces a cubic needs
    const m = Math.max(Math.hypot(c[0].x - 2 * c[1].x + c[2].x, c[0].y - 2 * c[1].y + c[2].y), Math.hypot(c[1].x - 2 * c[2].x + c[3].x, c[1].y - 2 * c[2].y + c[3].y))
    const n = Math.max(1, Math.ceil(Math.sqrt((0.75 * m) / tolerance)))
    for (let i = 1; i <= n; i++) out.push(i === n ? { x: c[3].x, y: c[3].y } : evalCubic(c, i / n))
  }
  return out
}

function rule(r: 'nonzero' | 'evenodd'): FillRule {
  return r === 'evenodd' ? FillRule.EvenOdd : FillRule.NonZero
}

/** The area that filled subpaths cover, as a clean region. */
export function regionOf(subpaths: Subpath[], fillRule: 'nonzero' | 'evenodd' = 'nonzero', tolerance = CURVE_TOLERANCE): Region {
  const rings = subpaths.map((sp) => flattenSubpath(sp, tolerance)).filter((r) => r.length >= 3)
  return booleanOpD(ClipType.Union, rings, null, rule(fillRule), PRECISION)
}

/** Everything covered by any of the regions. */
export function unite(...regions: Region[]): Region {
  return booleanOpD(ClipType.Union, regions.flat(), null, FillRule.NonZero, PRECISION)
}

/** The first region with the second taken out of it. */
export function subtract(a: Region, b: Region): Region {
  return booleanOpD(ClipType.Difference, a, b, FillRule.NonZero, PRECISION)
}

/** Where the two regions overlap. */
export function overlap(a: Region, b: Region): Region {
  return booleanOpD(ClipType.Intersection, a, b, FillRule.NonZero, PRECISION)
}

/** Grow a region outward by a distance, with round corners. A negative distance shrinks it. */
export function grow(region: Region, distance: number, tolerance = CURVE_TOLERANCE): Region {
  if (distance === 0) return unite(region)
  return inflatePathsD(region, distance, JoinType.Round, EndType.Polygon, 2, PRECISION, tolerance)
}

/** The area a stroked line covers. */
export function strokeRegion(points: Pt[], closed: boolean, width: number, roundCaps = false, tolerance = CURVE_TOLERANCE): Region {
  if (!(width > 0) || points.length < 2) return []
  const end = closed ? EndType.Joined : roundCaps ? EndType.Round : EndType.Butt
  return inflatePathsD([points], width / 2, JoinType.Round, end, 2, PRECISION, tolerance)
}

/** Net area: holes count against it. */
export function regionArea(region: Region): number {
  return Math.abs(region.reduce((a, ring) => a + areaD(ring), 0))
}

/** Only the outer rings, which fills every hole. */
export function withoutHoles(region: Region): Region {
  return region.filter((ring) => areaD(ring) > 0)
}

export function holesOf(region: Region): Region {
  return region.filter((ring) => areaD(ring) < 0)
}

export function ringArea(ring: Ring): number {
  return Math.abs(areaD(ring))
}

/** A circle as a ring fine enough to stay within the tolerance. */
export function circle(cx: number, cy: number, r: number, tolerance = CURVE_TOLERANCE): Ring {
  const n = Math.max(12, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - tolerance / r))))
  const ring: Ring = []
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    ring.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  return ring
}

export function regionBounds(region: Region): Rect | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of region) {
    for (const p of ring) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
  }
  return minX <= maxX ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null
}

/** Rings as closed subpaths of straight lines, for drawing and saving. */
export function regionToSubpaths(region: Region): Subpath[] {
  return region
    .filter((ring) => ring.length >= 3)
    .map((ring) => ({ start: { ...ring[0] }, segs: ring.slice(1).map((p, i) => lineSeg(ring[i], p)), closed: true }))
}

/**
 * The area artwork covers: its fills, its strokes at their width, and the
 * rectangle of each image (a picture's see-through parts are not traced).
 */
export function regionOfArtwork(group: FlatGroup, tolerance = CURVE_TOLERANCE): Region {
  const parts: Region[] = []
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') {
      n.children.forEach(visit)
    } else if (n.type === 'image') {
      parts.push([
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 }
        ].map((p) => applyMatrix(n.matrix, p))
      ])
    } else {
      if (n.style.fill) parts.push(regionOf(n.subpaths, n.style.fillRule, tolerance))
      if (n.style.stroke && n.style.strokeWidth > 0) {
        const round = n.style.extra['stroke-linecap'] === 'round'
        for (const sp of n.subpaths) parts.push(strokeRegion(flattenSubpath(sp, tolerance), sp.closed, n.style.strokeWidth, round, tolerance))
      }
    }
  }
  visit(group)
  return unite(...parts)
}
