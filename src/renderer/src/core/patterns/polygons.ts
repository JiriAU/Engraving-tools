/**
 * The plain geometry generated patterns need: cutting lines to the sheet,
 * shrinking and rounding the cells of a honeycomb, finding the cells around
 * scattered points, and joining loose edges into long lines.
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'
import { fitLine, fitRing } from '../shape/fitCurves'
import { CURVE_TOLERANCE } from '../shape/region'
import type { Rect } from '../svg/types'
import type { DraftLine } from './types'

export function polygonArea(poly: Pt[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

export function centroid(poly: Pt[]): Pt {
  let x = 0
  let y = 0
  for (const p of poly) {
    x += p.x
    y += p.y
  }
  return { x: x / poly.length, y: y / poly.length }
}

/** The part of a convex outline on the side of a line that its normal points to. */
export function cutHalfPlane(poly: Pt[], point: Pt, normal: Pt): Pt[] {
  const out: Pt[] = []
  const side = (p: Pt): number => (p.x - point.x) * normal.x + (p.y - point.y) * normal.y
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const sa = side(a)
    const sb = side(b)
    if (sa >= 0) out.push(a)
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb)
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  return out
}

/** A convex outline with every side moved inward by a distance, or null when nothing is left. */
export function insetConvex(poly: Pt[], distance: number): Pt[] | null {
  if (poly.length < 3) return null
  if (!(distance > 0)) return poly
  const turn = polygonArea(poly) >= 0 ? 1 : -1
  let out = poly
  for (let i = 0; i < poly.length && out.length >= 3; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 1e-9) continue
    // the inward side is to the left of a side when the outline runs with positive area
    const normal = { x: (-(b.y - a.y) / length) * turn, y: ((b.x - a.x) / length) * turn }
    out = cutHalfPlane(out, { x: a.x + normal.x * distance, y: a.y + normal.y * distance }, normal)
  }
  return out.length >= 3 && Math.abs(polygonArea(out)) > 1e-6 ? out : null
}

/** A convex outline with every side moved outward by a distance. Corners stay pointed, very sharp ones are cut off. */
export function growConvex(poly: Pt[], distance: number): Pt[] {
  if (poly.length < 3 || !(distance > 0)) return poly
  const turn = polygonArea(poly) >= 0 ? 1 : -1
  const n = poly.length
  const outward = (a: Pt, b: Pt): Pt | null => {
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    return length < 1e-9 ? null : { x: ((b.y - a.y) / length) * turn, y: (-(b.x - a.x) / length) * turn }
  }
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p = poly[i]
    const before = outward(poly[(i + n - 1) % n], p)
    const after = outward(p, poly[(i + 1) % n])
    if (!before || !after) continue
    const spread = 1 + before.x * after.x + before.y * after.y
    if (spread < 0.3) {
      out.push({ x: p.x + before.x * distance, y: p.y + before.y * distance }, { x: p.x + after.x * distance, y: p.y + after.y * distance })
    } else {
      out.push({ x: p.x + ((before.x + after.x) * distance) / spread, y: p.y + ((before.y + after.y) * distance) / spread })
    }
  }
  return out.length >= 3 ? out : poly
}

/** The radius of the largest circle around the middle of a convex outline that stays inside it. */
function roomInside(poly: Pt[]): number {
  const c = centroid(poly)
  let room = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 1e-9) continue
    room = Math.min(room, Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / length)
  }
  return Number.isFinite(room) ? room : 0
}

/**
 * A convex outline with its corners rounded: 0 leaves them sharp, 1 rounds
 * them as far as the sides allow, which turns a regular hexagon into a circle.
 */
export function roundConvex(poly: Pt[], amount: number, tolerance = CURVE_TOLERANCE): Pt[] {
  const radius = Math.min(1, Math.max(0, amount)) * roomInside(poly)
  if (!(radius > tolerance) || poly.length < 3) return poly
  const n = poly.length
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p = poly[i]
    const before = poly[(i + n - 1) % n]
    const after = poly[(i + 1) % n]
    const lenIn = Math.hypot(p.x - before.x, p.y - before.y)
    const lenOut = Math.hypot(after.x - p.x, after.y - p.y)
    if (lenIn < 1e-9 || lenOut < 1e-9) continue
    const back = { x: (before.x - p.x) / lenIn, y: (before.y - p.y) / lenIn }
    const on = { x: (after.x - p.x) / lenOut, y: (after.y - p.y) / lenOut }
    const inside = Math.acos(Math.min(1, Math.max(-1, back.x * on.x + back.y * on.y)))
    const half = Math.tan(inside / 2)
    if (!(half > 1e-6) || inside > Math.PI - 1e-3) {
      out.push(p)
      continue
    }
    // the arc starts and ends this far from the corner, and no further than the middle of either side
    const along = Math.min(radius / half, lenIn / 2, lenOut / 2)
    const r = along * half
    const from = { x: p.x + back.x * along, y: p.y + back.y * along }
    const to = { x: p.x + on.x * along, y: p.y + on.y * along }
    if (r < tolerance) {
      out.push(p)
      continue
    }
    const reach = r / Math.sin(inside / 2)
    const bis = { x: back.x + on.x, y: back.y + on.y }
    const bisLength = Math.hypot(bis.x, bis.y)
    const centre = { x: p.x + (bis.x / bisLength) * reach, y: p.y + (bis.y / bisLength) * reach }
    const a0 = Math.atan2(from.y - centre.y, from.x - centre.x)
    let sweep = Math.atan2(to.y - centre.y, to.x - centre.x) - a0
    while (sweep > Math.PI) sweep -= 2 * Math.PI
    while (sweep < -Math.PI) sweep += 2 * Math.PI
    const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (2 * Math.acos(Math.max(0, 1 - tolerance / r)))))
    for (let s = 0; s <= steps; s++) {
      const a = a0 + (sweep * s) / steps
      out.push({ x: centre.x + r * Math.cos(a), y: centre.y + r * Math.sin(a) })
    }
  }
  return out.length >= 3 ? out : poly
}

/** One straight piece cut to a rectangle (Liang and Barsky's method), or null when it misses. */
function clipPiece(a: Pt, b: Pt, r: Rect): [Pt, Pt, boolean, boolean] | null {
  let t0 = 0
  let t1 = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  const edges: [number, number][] = [
    [-dx, a.x - r.x],
    [dx, r.x + r.width - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.height - a.y]
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) {
      if (t > t1) return null
      if (t > t0) t0 = t
    } else {
      if (t < t0) return null
      if (t < t1) t1 = t
    }
  }
  if (t1 - t0 < 1e-12) return null
  const at = (t: number): Pt => ({ x: a.x + dx * t, y: a.y + dy * t })
  return [t0 > 0 ? at(t0) : a, t1 < 1 ? at(t1) : b, t0 > 0, t1 < 1]
}

/** The parts of a line that lie inside a rectangle. */
export function clipLine(line: DraftLine, r: Rect): DraftLine[] {
  const inside = (p: Pt): boolean => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
  if (line.points.every(inside)) return line.points.length >= 2 ? [line] : []
  const pts = line.closed ? [...line.points, line.points[0]] : line.points
  const runs: Pt[][] = []
  let current: Pt[] | null = null
  for (let i = 0; i + 1 < pts.length; i++) {
    const cut = clipPiece(pts[i], pts[i + 1], r)
    if (!cut) {
      current = null
      continue
    }
    const [from, to, entered, left] = cut
    if (current && !entered) current.push(to)
    else {
      current = [from, to]
      runs.push(current)
    }
    if (left) current = null
  }
  // a closed line that starts inside comes back to its start: the last run carries on into the first
  if (line.closed && runs.length > 1 && inside(pts[0])) {
    const first = runs[0]
    const last = runs[runs.length - 1]
    if (first[0] === pts[0] && last[last.length - 1] === pts[0]) {
      runs[0] = [...last, ...first.slice(1)]
      runs.pop()
    }
  }
  return runs.map((points) => ({ points, closed: false, smooth: line.smooth }))
}

/** A line as a path: straight pieces, or a few curves that follow its points. */
export function lineToSubpath(line: DraftLine): Subpath {
  const pts = line.points
  if (line.smooth && pts.length >= 3) return line.closed ? fitRing(pts) : fitLine(pts)
  return { start: { ...pts[0] }, segs: pts.slice(1).map((p, i) => lineSeg(pts[i], p)), closed: line.closed }
}

/**
 * The sides of cells as lines, each side once however many cells share it, and
 * joined end to end into lines as long as they will go, so that a laser scoring
 * them does not keep lifting off.
 */
export function cellEdges(cells: Pt[][]): DraftLine[] {
  const key = (p: Pt): string => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`
  const points = new Map<string, Pt>()
  const edges: { a: string; b: string; used: boolean }[] = []
  const seen = new Set<string>()
  const at = new Map<string, number[]>()
  for (const cell of cells) {
    for (let i = 0; i < cell.length; i++) {
      const a = key(cell[i])
      const b = key(cell[(i + 1) % cell.length])
      if (a === b) continue
      const id = a < b ? `${a}|${b}` : `${b}|${a}`
      if (seen.has(id)) continue
      seen.add(id)
      if (!points.has(a)) points.set(a, cell[i])
      if (!points.has(b)) points.set(b, cell[(i + 1) % cell.length])
      for (const k of [a, b]) {
        const list = at.get(k)
        if (list) list.push(edges.length)
        else at.set(k, [edges.length])
      }
      edges.push({ a, b, used: false })
    }
  }
  const lines: DraftLine[] = []
  const walk = (from: string): string[] => {
    const path: string[] = []
    let here = from
    for (;;) {
      const next = (at.get(here) ?? []).find((e) => !edges[e].used)
      if (next === undefined) return path
      edges[next].used = true
      here = edges[next].a === here ? edges[next].b : edges[next].a
      path.push(here)
    }
  }
  for (const e of edges) {
    if (e.used) continue
    e.used = true
    const forward = walk(e.b)
    const backward = walk(e.a)
    const keys = [...backward.reverse(), e.a, e.b, ...forward]
    const closed = keys.length > 3 && keys[0] === keys[keys.length - 1]
    if (closed) keys.pop()
    lines.push({ points: keys.map((k) => points.get(k) as Pt), closed, smooth: false })
  }
  return lines
}

export interface Site extends Pt {
  /** how far apart points are around this one */
  pitch: number
}

/**
 * The cell around each point: everything closer to it than to any other point.
 * The sheet is taken to repeat to the left and right, so cells at one edge are
 * shaped by the points at the other.
 */
export function cellsAround(sites: Site[], width: number): Pt[][] {
  const all: Site[] = []
  for (const s of sites) all.push({ ...s, x: s.x - width }, s, { ...s, x: s.x + width })
  const largest = sites.reduce((m, s) => Math.max(m, s.pitch), 0)
  if (!(largest > 0)) return []
  const bucket = largest * 2
  const grid = new Map<string, number[]>()
  all.forEach((s, i) => {
    const k = `${Math.floor(s.x / bucket)},${Math.floor(s.y / bucket)}`
    const list = grid.get(k)
    if (list) list.push(i)
    else grid.set(k, [i])
  })
  const cells: Pt[][] = []
  for (const s of sites) {
    const reach = s.pitch * 3
    let cell: Pt[] = [
      { x: s.x - reach, y: s.y - reach },
      { x: s.x + reach, y: s.y - reach },
      { x: s.x + reach, y: s.y + reach },
      { x: s.x - reach, y: s.y + reach }
    ]
    const near: { d: number; p: Site }[] = []
    const span = reach * 3
    for (let gx = Math.floor((s.x - span) / bucket); gx <= Math.floor((s.x + span) / bucket); gx++) {
      for (let gy = Math.floor((s.y - span) / bucket); gy <= Math.floor((s.y + span) / bucket); gy++) {
        for (const i of grid.get(`${gx},${gy}`) ?? []) {
          const p = all[i]
          const d = Math.hypot(p.x - s.x, p.y - s.y)
          if (d > 1e-9 && d <= span) near.push({ d, p })
        }
      }
    }
    near.sort((a, b) => a.d - b.d)
    for (const { d, p } of near) {
      const far = cell.reduce((m, c) => Math.max(m, Math.hypot(c.x - s.x, c.y - s.y)), 0)
      // a point more than twice as far away as the cell's furthest corner cannot cut it
      if (d / 2 > far) break
      cell = cutHalfPlane(cell, { x: (s.x + p.x) / 2, y: (s.y + p.y) / 2 }, { x: (s.x - p.x) / d, y: (s.y - p.y) / d })
      if (cell.length < 3) break
    }
    if (cell.length >= 3) cells.push(cell)
  }
  return cells
}
