/**
 * Cuts Bezier paths against straight, axis-aligned limits while keeping the
 * curves as curves. Used to trim a full wrap at the seam.
 *
 * Filled shapes are closed along the cut line (the classic Sutherland-Hodgman
 * walk, with curve pieces instead of polygon edges), which keeps the fill
 * correct for holes and for both fill rules. Stroke-only paths are cut open,
 * so no stroke is drawn along the seam.
 */

import {
  type CubicPts,
  type Pt,
  type Subpath,
  cubicCrossings,
  cubicsOf,
  dist,
  evalCubic,
  lineSeg,
  splitCubicAt,
  subpathFromCubics
} from './cubic'

export type ClipAxis = 'x' | 'y'
export type ClipMode = 'fill' | 'stroke'

interface Piece {
  cubic: CubicPts
  inside: boolean
}

const JOIN = 1e-7

function lineCubic(a: Pt, b: Pt): CubicPts {
  const s = lineSeg(a, b)
  return [a, s.c1, s.c2, s.p]
}

function cutPieces(sp: Subpath, axis: ClipAxis, bound: number, keepBelow: boolean, closeIt: boolean): Piece[] {
  const cubics = cubicsOf(sp)
  if (cubics.length === 0) return []
  const end = cubics[cubics.length - 1][3]
  if (closeIt && dist(end, sp.start) > JOIN) cubics.push(lineCubic(end, sp.start))

  const pieces: Piece[] = []
  const eps = 1e-9
  for (const c of cubics) {
    const ts = cubicCrossings(c[0][axis], c[1][axis], c[2][axis], c[3][axis], bound)
    const parts = ts.length > 0 ? splitCubicAt(c, ts) : [c]
    // Put the cut points exactly on the limit.
    for (let i = 0; i < parts.length - 1; i++) {
      const snapped = { ...parts[i][3], [axis]: bound } as Pt
      parts[i] = [parts[i][0], parts[i][1], parts[i][2], snapped]
      parts[i + 1] = [snapped, parts[i + 1][1], parts[i + 1][2], parts[i + 1][3]]
    }
    for (const part of parts) {
      const onLine = part.every((p) => Math.abs(p[axis] - bound) <= eps)
      const mid = evalCubic(part, 0.5)[axis]
      const inside = onLine || (keepBelow ? mid <= bound + eps : mid >= bound - eps)
      pieces.push({ cubic: part, inside })
    }
  }
  return pieces
}

function clipHalf(sp: Subpath, axis: ClipAxis, bound: number, keepBelow: boolean, mode: ClipMode): Subpath[] {
  const closeIt = mode === 'fill' || sp.closed
  const pieces = cutPieces(sp, axis, bound, keepBelow, closeIt)
  if (pieces.length === 0) return []
  if (pieces.every((p) => p.inside)) return [sp]
  if (pieces.every((p) => !p.inside)) return []

  if (mode === 'fill') {
    const out: CubicPts[] = []
    let cur: Pt | null = null
    for (const p of pieces) {
      if (!p.inside) continue
      if (cur && dist(cur, p.cubic[0]) > JOIN) out.push(lineCubic(cur, p.cubic[0]))
      out.push(p.cubic)
      cur = p.cubic[3]
    }
    if (cur && dist(cur, out[0][0]) > JOIN) out.push(lineCubic(cur, out[0][0]))
    const res = subpathFromCubics(out, true)
    return res ? [res] : []
  }

  // Stroke: keep the inside runs as separate open paths.
  const runs: CubicPts[][] = []
  let run: CubicPts[] | null = null
  for (const p of pieces) {
    if (p.inside) {
      if (!run) {
        run = []
        runs.push(run)
      }
      run.push(p.cubic)
    } else {
      run = null
    }
  }
  // A closed path whose start lies inside: the last run continues into the first.
  if (sp.closed && runs.length > 1 && pieces[0].inside && pieces[pieces.length - 1].inside) {
    const last = runs.pop() as CubicPts[]
    runs[0] = [...last, ...runs[0]]
  }
  const out: Subpath[] = []
  for (const r of runs) {
    const res = subpathFromCubics(r, false)
    if (res) out.push(res)
  }
  return out
}

/** Keep only the parts of the subpaths with min <= coordinate <= max. */
export function clipSubpaths(
  subpaths: Subpath[],
  axis: ClipAxis,
  min: number,
  max: number,
  mode: ClipMode
): Subpath[] {
  let current = subpaths
  for (const [bound, keepBelow] of [
    [min, false],
    [max, true]
  ] as [number, boolean][]) {
    const next: Subpath[] = []
    for (const sp of current) next.push(...clipHalf(sp, axis, bound, keepBelow, mode))
    current = next
  }
  return current
}

/** Signed area of closed subpaths (shoelace on the curves, exact for cubics). */
export function signedArea(subpaths: Subpath[]): number {
  let area = 0
  for (const sp of subpaths) {
    const cubics = cubicsOf(sp)
    if (cubics.length === 0) continue
    const end = cubics[cubics.length - 1][3]
    if (dist(end, sp.start) > JOIN) cubics.push(lineCubic(end, sp.start))
    for (const c of cubics) {
      // integral of x dy over a cubic Bezier
      const [p0, p1, p2, p3] = c
      area +=
        (p0.x * (-10 * p0.y + 6 * p1.y + 3 * p2.y + p3.y) +
          p1.x * (-6 * p0.y + 3 * p2.y + 3 * p3.y) +
          p2.x * (-3 * p0.y - 3 * p1.y + 6 * p3.y) +
          p3.x * (-p0.y - 3 * p1.y - 6 * p2.y + 10 * p3.y)) /
        20
    }
  }
  return area
}
