/**
 * The way a flat surface looks in a photo: straight lines stay straight, but
 * sizes and angles change with the place. Four points whose true places are
 * known are enough to undo it.
 */

import type { Pt } from '../bezier/cubic'

/**
 * A 3 × 3 matrix, row by row. It takes (x, y) to (X / W, Y / W), with
 * X = h0 x + h1 y + h2, Y = h3 x + h4 y + h5 and W = h6 x + h7 y + h8.
 */
export type Homography = [number, number, number, number, number, number, number, number, number]

export const SAME: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export function applyH(h: Homography, p: Pt): Pt {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w }
}

/**
 * The third number of a mapped point. It keeps one sign over everything that
 * is in front of the camera; where it changes sign, a place lies past the horizon.
 */
export function depthH(h: Homography, p: Pt): number {
  return h[6] * p.x + h[7] * p.y + h[8]
}

/** a × b: what `b` does first and `a` after it, as one mapping. */
export function multiplyH(a: Homography, b: Homography): Homography {
  const out = new Array<number>(9)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
  }
  return out as Homography
}

export function invertH(h: Homography): Homography {
  const [a, b, c, d, e, f, g, i, j] = h
  const A = e * j - f * i
  const B = f * g - d * j
  const C = d * i - e * g
  const det = a * A + b * B + c * C
  if (!(Math.abs(det) > 1e-300)) throw new Error('The four marks do not make a four-sided shape.')
  return [A / det, (c * i - b * j) / det, (b * f - c * e) / det, B / det, (a * j - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * i) / det, (a * e - b * d) / det]
}

/** Moves by (tx, ty). */
export function shiftH(tx: number, ty: number): Homography {
  return [1, 0, tx, 0, 1, ty, 0, 0, 1]
}

/** Makes everything `k` times as far from `centre`. */
export function scaleAboutH(centre: Pt, k: number): Homography {
  return [k, 0, centre.x * (1 - k), 0, k, centre.y * (1 - k), 0, 0, 1]
}

/** Solves a small set of linear equations in place. Null when they have no single answer. */
function solve(m: number[][], rhs: number[]): number[] | null {
  const n = rhs.length
  for (let col = 0; col < n; col++) {
    let best = col
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[best][col])) best = r
    if (!(Math.abs(m[best][col]) > 1e-12)) return null
    ;[m[col], m[best]] = [m[best], m[col]]
    ;[rhs[col], rhs[best]] = [rhs[best], rhs[col]]
    for (let r = col + 1; r < n; r++) {
      const k = m[r][col] / m[col][col]
      if (k === 0) continue
      for (let c = col; c < n; c++) m[r][c] -= k * m[col][c]
      rhs[r] -= k * rhs[col]
    }
  }
  const x = new Array<number>(n)
  for (let r = n - 1; r >= 0; r--) {
    let sum = rhs[r]
    for (let c = r + 1; c < n; c++) sum -= m[r][c] * x[c]
    x[r] = sum / m[r][r]
  }
  return x
}

/** A point's coordinates brought near zero and near one, so that the equations are well behaved. */
function tidy(points: Pt[]): { points: Pt[]; undo: Homography; make: Homography } {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length
  const spread = points.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / points.length || 1
  return {
    points: points.map((p) => ({ x: (p.x - cx) / spread, y: (p.y - cy) / spread })),
    make: [1 / spread, 0, -cx / spread, 0, 1 / spread, -cy / spread, 0, 0, 1],
    undo: [spread, 0, cx, 0, spread, cy, 0, 0, 1]
  }
}

/** Whether three of four points lie in a line, or two are the same. */
function inLine(points: Pt[]): boolean {
  for (let skip = 0; skip < 4; skip++) {
    const [a, b, c] = points.filter((_, i) => i !== skip)
    const ab = Math.hypot(b.x - a.x, b.y - a.y)
    const ac = Math.hypot(c.x - a.x, c.y - a.y)
    if (!(ab > 0) || !(ac > 0)) return true
    if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-9 * ab * ac) return true
  }
  return false
}

/**
 * The mapping that takes each of four points to its partner. Throws, in words
 * for the user, when three of the four lie in a line.
 */
export function homographyFrom(from: Pt[], to: Pt[]): Homography {
  if (from.length !== 4 || to.length !== 4) throw new Error('Four marks are needed.')
  if (inLine(from) || inLine(to)) throw new Error('The four marks do not make a four-sided shape.')
  const a = tidy(from)
  const b = tidy(to)
  const rows: number[][] = []
  const rhs: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = a.points[i]
    const { x: u, y: v } = b.points[i]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    rhs.push(u)
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    rhs.push(v)
  }
  const s = solve(rows, rhs)
  if (!s) throw new Error('The four marks do not make a four-sided shape.')
  const h = multiplyH(b.undo, multiplyH([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], 1], a.make))
  // scaled so that the numbers say something on their own: the last one is 1 where that can be
  const k = Math.abs(h[8]) > 1e-12 ? h[8] : 1
  return h.map((v) => v / k) as Homography
}

/** How many times larger a small thing at `p` comes out of the mapping, as one figure for both directions. */
export function scaleAt(h: Homography, p: Pt): number {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  const q = applyH(h, p)
  // the derivative of (X / W, Y / W)
  const a = (h[0] - q.x * h[6]) / w
  const b = (h[1] - q.x * h[7]) / w
  const c = (h[3] - q.y * h[6]) / w
  const d = (h[4] - q.y * h[7]) / w
  return Math.sqrt(Math.abs(a * d - b * c))
}

export type QuadFault = 'crossed' | 'mirrored' | 'small'

/**
 * What is wrong with four points picked in a photo as the corners of a
 * rectangle, clockwise from the first: nothing (null), they cross over, they
 * run the other way round, or they are too close together to measure by.
 */
export function quadFault(points: Pt[], least = 8): QuadFault | null {
  let positive = 0
  let negative = 0
  for (let i = 0; i < 4; i++) {
    const a = points[i]
    const b = points[(i + 1) % 4]
    const c = points[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (cross > 0) positive++
    else if (cross < 0) negative++
  }
  for (let i = 0; i < 4; i++) {
    const a = points[i]
    const b = points[(i + 1) % 4]
    if (Math.hypot(b.x - a.x, b.y - a.y) < least) return 'small'
  }
  // y runs down in a photo, so clockwise as seen turns right at every corner
  if (positive === 4) return null
  if (negative === 4) return 'mirrored'
  return 'crossed'
}
