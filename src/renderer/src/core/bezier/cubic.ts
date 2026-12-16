/** Cubic Bezier primitives shared by the warp, the clipper and the SVG code. */

export interface Pt {
  x: number
  y: number
}

/** A cubic segment that continues from the current point. */
export interface Seg {
  c1: Pt
  c2: Pt
  p: Pt
}

export interface Subpath {
  start: Pt
  segs: Seg[]
  closed: boolean
}

export type CubicPts = [Pt, Pt, Pt, Pt]

export function lerp(a: Pt, b: Pt, t: number): Pt {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** A straight line as a cubic, with evenly spaced control points. */
export function lineSeg(a: Pt, b: Pt): Seg {
  return { c1: lerp(a, b, 1 / 3), c2: lerp(a, b, 2 / 3), p: { x: b.x, y: b.y } }
}

export function quadSeg(a: Pt, q: Pt, b: Pt): Seg {
  return { c1: lerp(a, q, 2 / 3), c2: lerp(b, q, 2 / 3), p: { x: b.x, y: b.y } }
}

export function evalCubic(c: CubicPts, t: number): Pt {
  const m = 1 - t
  const a = m * m * m
  const b = 3 * m * m * t
  const d = 3 * m * t * t
  const e = t * t * t
  return {
    x: a * c[0].x + b * c[1].x + d * c[2].x + e * c[3].x,
    y: a * c[0].y + b * c[1].y + d * c[2].y + e * c[3].y
  }
}

export function splitCubic(c: CubicPts, t: number): [CubicPts, CubicPts] {
  const ab = lerp(c[0], c[1], t)
  const bc = lerp(c[1], c[2], t)
  const cd = lerp(c[2], c[3], t)
  const abc = lerp(ab, bc, t)
  const bcd = lerp(bc, cd, t)
  const m = lerp(abc, bcd, t)
  return [
    [c[0], ab, abc, m],
    [m, bcd, cd, c[3]]
  ]
}

/** Split at several parameters (sorted, each in (0, 1)). */
export function splitCubicAt(c: CubicPts, ts: number[]): CubicPts[] {
  const out: CubicPts[] = []
  let rest = c
  let prev = 0
  for (const t of ts) {
    const local = (t - prev) / (1 - prev)
    const [a, b] = splitCubic(rest, local)
    out.push(a)
    rest = b
    prev = t
  }
  out.push(rest)
  return out
}

/**
 * Parameters t in (0, 1) where one coordinate of a cubic equals a value.
 * b0..b3 are that coordinate of the four control points.
 */
export function cubicCrossings(b0: number, b1: number, b2: number, b3: number, value: number): number[] {
  const p0 = b0 - value
  const p1 = b1 - value
  const p2 = b2 - value
  const p3 = b3 - value
  // The curve lies inside the hull of its control points.
  if ((p0 > 0 && p1 > 0 && p2 > 0 && p3 > 0) || (p0 < 0 && p1 < 0 && p2 < 0 && p3 < 0)) return []

  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 3 * p0 - 6 * p1 + 3 * p2
  const c = -3 * p0 + 3 * p1
  const d = p0
  const scale = Math.max(Math.abs(p0), Math.abs(p1), Math.abs(p2), Math.abs(p3), 1e-300)
  const tiny = scale * 1e-12

  let roots: number[] = []
  if (Math.abs(a) > tiny) {
    // Depressed cubic t = x - b/(3a):  x^3 + p x + q = 0
    const bn = b / a
    const cn = c / a
    const dn = d / a
    const p = cn - (bn * bn) / 3
    const q = (2 * bn * bn * bn) / 27 - (bn * cn) / 3 + dn
    const shift = bn / 3
    const disc = (q * q) / 4 + (p * p * p) / 27
    if (disc > 0) {
      const sq = Math.sqrt(disc)
      roots = [Math.cbrt(-q / 2 + sq) + Math.cbrt(-q / 2 - sq) - shift]
    } else if (Math.abs(p) < 1e-300) {
      roots = [-shift]
    } else {
      const r = 2 * Math.sqrt(-p / 3)
      const arg = Math.max(-1, Math.min(1, (3 * q) / (p * r)))
      const phi = Math.acos(arg) / 3
      roots = [0, 1, 2].map((k) => r * Math.cos(phi - (2 * Math.PI * k) / 3) - shift)
    }
  } else if (Math.abs(b) > tiny) {
    const disc = c * c - 4 * b * d
    if (disc >= 0) {
      const sq = Math.sqrt(disc)
      roots = [(-c + sq) / (2 * b), (-c - sq) / (2 * b)]
    }
  } else if (Math.abs(c) > tiny) {
    roots = [-d / c]
  }

  const f = (t: number): number => ((a * t + b) * t + c) * t + d
  const df = (t: number): number => (3 * a * t + 2 * b) * t + c
  const out: number[] = []
  for (let t of roots) {
    for (let i = 0; i < 3; i++) {
      const slope = df(t)
      if (Math.abs(slope) < 1e-300) break
      t -= f(t) / slope
    }
    if (t > 1e-9 && t < 1 - 1e-9 && !out.some((o) => Math.abs(o - t) < 1e-9)) out.push(t)
  }
  return out.sort((x, y) => x - y)
}

/** Iterate a subpath's segments as four control points each. */
export function cubicsOf(sp: Subpath): CubicPts[] {
  const out: CubicPts[] = []
  let cur = sp.start
  for (const s of sp.segs) {
    out.push([cur, s.c1, s.c2, s.p])
    cur = s.p
  }
  return out
}

export function subpathFromCubics(cubics: CubicPts[], closed: boolean): Subpath | null {
  if (cubics.length === 0) return null
  return {
    start: cubics[0][0],
    segs: cubics.map((c) => ({ c1: c[1], c2: c[2], p: c[3] })),
    closed
  }
}

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function emptyBox(): Box {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}

export function boxIsEmpty(b: Box): boolean {
  return !(b.maxX >= b.minX && b.maxY >= b.minY)
}

function extendPoint(b: Box, x: number, y: number): void {
  if (x < b.minX) b.minX = x
  if (x > b.maxX) b.maxX = x
  if (y < b.minY) b.minY = y
  if (y > b.maxY) b.maxY = y
}

function extrema(p0: number, p1: number, p2: number, p3: number): number[] {
  // derivative: 3[(p1-p0)(1-t)^2 + 2(p2-p1)(1-t)t + (p3-p2)t^2]
  const a = p1 - p0
  const b = p2 - p1
  const c = p3 - p2
  const qa = a - 2 * b + c
  const qb = 2 * (b - a)
  const qc = a
  const out: number[] = []
  if (Math.abs(qa) < 1e-12) {
    if (Math.abs(qb) > 1e-12) out.push(-qc / qb)
  } else {
    const disc = qb * qb - 4 * qa * qc
    if (disc >= 0) {
      const sq = Math.sqrt(disc)
      out.push((-qb + sq) / (2 * qa), (-qb - sq) / (2 * qa))
    }
  }
  return out.filter((t) => t > 0 && t < 1)
}

/** Tight bounding box of subpaths (curve extremes, not control points). */
export function extendBox(b: Box, subpaths: Subpath[]): Box {
  for (const sp of subpaths) {
    extendPoint(b, sp.start.x, sp.start.y)
    for (const c of cubicsOf(sp)) {
      extendPoint(b, c[3].x, c[3].y)
      for (const t of extrema(c[0].x, c[1].x, c[2].x, c[3].x)) {
        const p = evalCubic(c, t)
        extendPoint(b, p.x, p.y)
      }
      for (const t of extrema(c[0].y, c[1].y, c[2].y, c[3].y)) {
        const p = evalCubic(c, t)
        extendPoint(b, p.x, p.y)
      }
    }
  }
  return b
}

export function mapSubpath(sp: Subpath, f: (p: Pt) => Pt): Subpath {
  return {
    start: f(sp.start),
    segs: sp.segs.map((s) => ({ c1: f(s.c1), c2: f(s.c2), p: f(s.p) })),
    closed: sp.closed
  }
}
