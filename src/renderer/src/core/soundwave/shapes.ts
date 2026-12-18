/**
 * A waveform as shapes: a row of bars, one smooth outline, or bars standing
 * round a ring. For engraving the shapes are filled. For cutting, loose bars
 * would fall apart, so a strip (the spine) joins them into one piece.
 */

import { type Pt, type Seg, type Subpath, lineSeg, mapSubpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, circle, regionOf, subtract, unite } from '../shape/region'
import { rectPath } from '../svg/shapes'

export type WaveStyle = 'bars' | 'outline' | 'ring'
/** Bars grow both ways from the middle, or one way from a base line. */
export type WaveSide = 'both' | 'up'

export interface WaveOptions {
  style: WaveStyle
  /** bars and outline: the size of the whole waveform */
  width: number
  height: number
  /** ring: the diameter over the tips of the tallest bars, and that of the circle the bars stand round */
  outer: number
  inner: number
  /** how much of the room a bar has is bar; the rest is the gap to the next */
  fill: number
  round: boolean
  side: WaveSide
  /** thickness of the strip that joins the bars into one piece; 0 for none */
  spine: number
  /** the shortest a bar is drawn, so that silence still shows */
  least: number
}

export interface WaveShape {
  /** filled shapes, in a box from (0, 0) to (width, height) */
  subpaths: Subpath[]
  width: number
  height: number
  /** everything is one piece, which a cut needs */
  joined: boolean
  /** the width of a bar, and of the gap between two bars where they are closest; 0 for an outline */
  bar: number
  gap: number
  /** ring: the diameter of the empty middle; 0 otherwise */
  hollow: number
}

const KAPPA = 0.5522847498307936
/** what bars and their spine are made to overlap by, so that joining them leaves no slit */
const OVERLAP = 0.05

function check(levels: number[], o: WaveOptions): void {
  if (levels.length < 2) throw new Error('A waveform needs at least two bars.')
  if (o.style === 'ring') {
    if (!(o.outer > 0)) throw new Error('The ring needs a size.')
    if (!(o.inner > 0 && o.inner < o.outer)) throw new Error('The circle the bars stand round has to be smaller than the ring.')
    if (o.spine > 0 && o.side === 'up' && o.spine >= o.inner / 2) throw new Error('The joining band is wider than the middle of the ring has room for.')
  } else {
    if (!(o.width > 0 && o.height > 0)) throw new Error('The waveform needs a width and a height.')
    if (o.spine >= o.height) throw new Error('The joining strip is as thick as the waveform is high.')
  }
}

/** A bar standing on y = bottom: straight sides, with a half-round end where asked. */
function bar(x: number, top: number, w: number, bottom: number, roundTop: boolean, roundBottom: boolean): Subpath {
  const r = w / 2
  const k = r * KAPPA
  const h = bottom - top
  // a bar shorter than its ends are round is drawn with flatter ends
  const rt = roundTop ? Math.min(r, roundBottom ? h / 2 : h) : 0
  const rb = roundBottom ? Math.min(r, roundTop ? h / 2 : h) : 0
  const kt = (rt / r) * k || 0
  const kb = (rb / r) * k || 0
  const segs: Seg[] = []
  const start: Pt = { x, y: top + rt }
  let cur = start
  const line = (p: Pt): void => {
    if (Math.hypot(p.x - cur.x, p.y - cur.y) < 1e-9) return
    segs.push(lineSeg(cur, p))
    cur = p
  }
  const curve = (c1: Pt, c2: Pt, p: Pt): void => {
    segs.push({ c1, c2, p })
    cur = p
  }
  if (rt > 0) {
    curve({ x, y: top + rt - kt }, { x: x + r - k, y: top }, { x: x + r, y: top })
    curve({ x: x + r + k, y: top }, { x: x + w, y: top + rt - kt }, { x: x + w, y: top + rt })
  } else {
    line({ x: x + w, y: top })
  }
  line({ x: x + w, y: bottom - rb })
  if (rb > 0) {
    curve({ x: x + w, y: bottom - rb + kb }, { x: x + r + k, y: bottom }, { x: x + r, y: bottom })
    curve({ x: x + r - k, y: bottom }, { x, y: bottom - rb + kb }, { x, y: bottom - rb })
  } else {
    line({ x, y: bottom })
  }
  return { start, segs, closed: true }
}

function joinedUp(parts: Subpath[], spine: Region): Subpath[] {
  return regionToCurves(unite(regionOf(parts), spine))
}

function bars(levels: number[], o: WaveOptions): WaveShape {
  const n = levels.length
  const pitch = o.width / n
  const w = pitch * Math.min(1, Math.max(0.05, o.fill))
  const spine = Math.max(0, o.spine)
  // bars that stand on a spine stand on top of it
  const room = o.side === 'up' ? o.height - spine : o.height
  const least = Math.min(room, Math.max(o.least, o.round ? (o.side === 'up' ? w / 2 : w) : 0))
  const parts: Subpath[] = []
  for (let i = 0; i < n; i++) {
    const length = Math.min(room, Math.max(least, levels[i] * room))
    const x = i * pitch + (pitch - w) / 2
    if (o.side === 'both') {
      parts.push(bar(x, (o.height - length) / 2, w, (o.height + length) / 2, o.round, o.round))
    } else {
      const foot = spine > 0 ? room + Math.min(OVERLAP, spine) : room
      parts.push(bar(x, room - length, w, foot, o.round, false))
    }
  }
  const shape = { width: o.width, height: o.height, bar: w, gap: pitch - w, hollow: 0 }
  if (!(spine > 0)) return { ...shape, subpaths: parts, joined: false }
  const y = o.side === 'both' ? (o.height - spine) / 2 : o.height - spine
  const strip = regionOf(rectPath(0, y, o.width, spine, o.round ? spine / 2 : 0, o.round ? spine / 2 : 0))
  return { ...shape, subpaths: joinedUp(parts, strip), joined: true }
}

/**
 * Slopes for a smooth line through the points that never rises above the
 * higher or dips below the lower of two neighbours (Fritsch and Carlson's
 * rule), so the outline cannot swing through the middle line.
 */
function slopes(xs: number[], ys: number[]): number[] {
  const n = ys.length
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  const m: number[] = new Array<number>(n).fill(0)
  m[0] = d[0]
  m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0
      m[i + 1] = 0
      continue
    }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  return m
}

function outline(levels: number[], o: WaveOptions): WaveShape {
  const pitch = o.width / levels.length
  const full = o.side === 'both' ? o.height / 2 : o.height
  const least = Math.min(full, Math.max(o.least, 0) / (o.side === 'both' ? 2 : 1))
  // one point over the middle of each bar's place, and a thin start and end
  const xs = [0, ...levels.map((_, i) => (i + 0.5) * pitch), o.width]
  const hs = [least, ...levels.map((l) => Math.min(full, Math.max(least, l * full))), least]
  const m = slopes(xs, hs)
  const base = o.side === 'both' ? o.height / 2 : o.height
  const last = xs.length - 1
  const top = (i: number): Pt => ({ x: xs[i], y: base - hs[i] })
  const segs: Seg[] = []
  for (let i = 0; i < last; i++) {
    const third = (xs[i + 1] - xs[i]) / 3
    segs.push({ c1: { x: xs[i] + third, y: base - hs[i] - m[i] * third }, c2: { x: xs[i + 1] - third, y: base - hs[i + 1] + m[i + 1] * third }, p: top(i + 1) })
  }
  if (o.side === 'both') {
    const under = (i: number): Pt => ({ x: xs[i], y: base + hs[i] })
    if (hs[last] > 0) segs.push(lineSeg(top(last), under(last)))
    for (let i = last; i > 0; i--) {
      const third = (xs[i] - xs[i - 1]) / 3
      segs.push({ c1: { x: xs[i] - third, y: base + hs[i] - m[i] * third }, c2: { x: xs[i - 1] + third, y: base + hs[i - 1] + m[i - 1] * third }, p: under(i - 1) })
    }
  } else {
    if (hs[last] > 0) segs.push(lineSeg(top(last), { x: o.width, y: o.height }))
    segs.push(lineSeg({ x: o.width, y: o.height }, { x: 0, y: o.height }))
  }
  return { subpaths: [{ start: top(0), segs, closed: true }], width: o.width, height: o.height, joined: true, bar: 0, gap: 0, hollow: 0 }
}

function ring(levels: number[], o: WaveOptions): WaveShape {
  const n = levels.length
  const rOut = o.outer / 2
  const rIn = o.inner / 2
  const spine = Math.max(0, o.spine)
  const pitch = (2 * Math.PI * rIn) / n
  const w = pitch * Math.min(1, Math.max(0.05, o.fill))
  const room = rOut - rIn
  const least = Math.min(room, Math.max(o.least, o.round ? w : 0))
  const middle = (rIn + rOut) / 2
  const parts: Subpath[] = []
  for (let i = 0; i < n; i++) {
    const length = Math.min(room, Math.max(least, levels[i] * room))
    // drawn pointing up from the centre, then turned to its place: the first bar is at the top, the rest go clockwise
    const from = o.side === 'both' ? middle - length / 2 : rIn - (spine > 0 ? Math.min(OVERLAP, spine) : 0)
    const to = o.side === 'both' ? middle + length / 2 : rIn + length
    const up = bar(-w / 2, -to, w, -from, o.round, o.round && !(o.side === 'up' && spine > 0))
    const a = (2 * Math.PI * i) / n
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    parts.push(mapSubpath(up, (p) => ({ x: rOut + p.x * cos - p.y * sin, y: rOut + p.x * sin + p.y * cos })))
  }
  const hollow = 2 * (o.side === 'up' ? rIn - spine : rIn)
  const shape = { width: o.outer, height: o.outer, bar: w, gap: pitch - w, hollow }
  if (!(spine > 0)) return { ...shape, subpaths: parts, joined: false }
  const [bandOut, bandIn] = o.side === 'both' ? [middle + spine / 2, middle - spine / 2] : [rIn, rIn - spine]
  const band = subtract([circle(rOut, rOut, bandOut, 0.01)], [circle(rOut, rOut, bandIn, 0.01)])
  return { ...shape, subpaths: joinedUp(parts, band), joined: true }
}

/** The waveform of the given bar heights (0 to 1) in the chosen style. Throws, in words for the user, when the sizes cannot work. */
export function waveShape(levels: number[], o: WaveOptions): WaveShape {
  check(levels, o)
  if (o.style === 'outline') return outline(levels, o)
  if (o.style === 'ring') return ring(levels, o)
  return bars(levels, o)
}
