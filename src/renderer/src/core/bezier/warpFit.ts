/**
 * Warps Bezier paths through a WarpMap and returns Bezier paths.
 *
 * A warped Bezier is not a Bezier, so each cubic is replaced by the cubic that
 * matches the warped curve's end points and end tangents (the tangents come
 * from the map's Jacobian). Where that is not close enough the cubic is split
 * in half and each half is fitted again.
 */

import type { WarpMap } from '../geometry/mappings/types'
import {
  type CubicPts,
  type Pt,
  type Subpath,
  cubicCrossings,
  cubicsOf,
  dist,
  evalCubic,
  lineSeg,
  splitCubic,
  splitCubicAt
} from './cubic'

/** What a warp needs of a map: where a point goes, how the map stretches there, and where it has kinks. */
export type WarpSource = Pick<WarpMap, 'eval' | 'breaksY' | 'bandOf'>

export interface WarpOptions {
  /** largest allowed distance between the fitted and the true curve, in mm */
  tolerance: number
  maxDepth: number
}

export const DEFAULT_WARP: WarpOptions = { tolerance: 0.01, maxDepth: 12 }

const CHECKS = [0.25, 0.5, 0.75]

function fit(map: WarpSource, c: CubicPts, band: number, depth: number, opts: WarpOptions, out: CubicPts[]): void {
  const e0 = map.eval(c[0].x, c[0].y, band)
  const e3 = map.eval(c[3].x, c[3].y, band)
  const d0x = c[1].x - c[0].x
  const d0y = c[1].y - c[0].y
  const d1x = c[3].x - c[2].x
  const d1y = c[3].y - c[2].y
  const q: CubicPts = [
    { x: e0.u, y: e0.v },
    { x: e0.u + e0.ux * d0x + e0.uy * d0y, y: e0.v + e0.vx * d0x + e0.vy * d0y },
    { x: e3.u - (e3.ux * d1x + e3.uy * d1y), y: e3.v - (e3.vx * d1x + e3.vy * d1y) },
    { x: e3.u, y: e3.v }
  ]
  if (depth < opts.maxDepth) {
    for (const t of CHECKS) {
      const p = evalCubic(c, t)
      const truth = map.eval(p.x, p.y, band)
      const got = evalCubic(q, t)
      if (Math.hypot(got.x - truth.u, got.y - truth.v) > opts.tolerance) {
        const [a, b] = splitCubic(c, 0.5)
        fit(map, a, band, depth + 1, opts, out)
        fit(map, b, band, depth + 1, opts, out)
        return
      }
    }
  }
  out.push(q)
}

/** Warp one cubic. It is first cut where it crosses a kink line of the map. */
export function warpCubic(map: WarpSource, c: CubicPts, opts: WarpOptions = DEFAULT_WARP, out: CubicPts[] = []): CubicPts[] {
  let pieces: CubicPts[] = [c]
  if (map.breaksY.length > 0) {
    const ts: number[] = []
    for (const y of map.breaksY) {
      for (const t of cubicCrossings(c[0].y, c[1].y, c[2].y, c[3].y, y)) ts.push(t)
    }
    if (ts.length > 0) {
      ts.sort((a, b) => a - b)
      pieces = splitCubicAt(
        c,
        ts.filter((t, i) => i === 0 || t - ts[i - 1] > 1e-9)
      )
    }
  }
  for (const piece of pieces) {
    const mid = evalCubic(piece, 0.5)
    fit(map, piece, map.bandOf(mid.y), 0, opts, out)
  }
  return out
}

export function warpSubpath(map: WarpSource, sp: Subpath, opts: WarpOptions = DEFAULT_WARP): Subpath {
  const cubics = cubicsOf(sp)
  const end: Pt = cubics.length > 0 ? cubics[cubics.length - 1][3] : sp.start
  // A closed path's last edge back to the start is a straight line that must be warped too.
  if (sp.closed && dist(end, sp.start) > 1e-9) {
    const closing = lineSeg(end, sp.start)
    cubics.push([end, closing.c1, closing.c2, closing.p])
  }
  const out: CubicPts[] = []
  for (const c of cubics) warpCubic(map, c, opts, out)
  const s = map.eval(sp.start.x, sp.start.y)
  const start = { x: s.u, y: s.v }
  const segs = out.map((c) => ({ c1: c[1], c2: c[2], p: c[3] }))
  if (sp.closed && segs.length > 0) segs[segs.length - 1].p = { x: start.x, y: start.y }
  return { start, segs, closed: sp.closed }
}

export function warpSubpaths(map: WarpSource, subpaths: Subpath[], opts: WarpOptions = DEFAULT_WARP): Subpath[] {
  return subpaths.map((sp) => warpSubpath(map, sp, opts))
}
