/**
 * The marks of each style, before they are cut to the picture and written as
 * curves: dots as circles, lines as closed outlines whose width follows the photo.
 */

import type { Pt } from '../bezier/cubic'
import type { Ring } from '../shape/region'
import type { InkSampler } from './sample'
import { type LineArtSettings, MAX_MARKS, SAFELY } from './types'

export interface Dot {
  x: number
  y: number
  r: number
}

export interface Drawn {
  /** round dots that lie wholly in the picture */
  dots: Dot[]
  /** outlines that may cross one another or the edge of the picture, to be joined and cut to it */
  rings: Ring[]
  /** how many marks that is: dots, or lines */
  marks: number
}

/** More places along the lines than this take too long to draw and to open. */
const MOST_SAMPLES = 600000

const TOO_MANY_LINES = 'That would be too many lines. Space them further apart.'

/** How far apart a line is read: close enough to follow the photo, far enough to keep the file light. */
function stepFor(spacing: number): number {
  return Math.min(0.5, Math.max(0.15, spacing / 3))
}

/**
 * A line of changing width as a closed outline: along one side and back along
 * the other, cut square at both ends.
 */
export function ribbon(points: Pt[], thick: number[]): Ring {
  const n = points.length
  const left: Pt[] = []
  const right: Pt[] = []
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)]
    const b = points[Math.min(n - 1, i + 1)]
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const nx = -(b.y - a.y) / length
    const ny = (b.x - a.x) / length
    const h = thick[i] / 2
    left.push({ x: points[i].x + nx * h, y: points[i].y + ny * h })
    right.push({ x: points[i].x - nx * h, y: points[i].y - ny * h })
  }
  return [...left, ...right.reverse()]
}

/**
 * The lengths of a line that are drawn, each as an outline. A line is drawn
 * where the photo asks for at least half the thinnest line the laser draws,
 * and never thinner than `least`; elsewhere it stops, so the light parts stay clear.
 */
export function ribbons(points: Pt[], wanted: number[], thinnest: number, whole = false, least = thinnest): Ring[] {
  const out: Ring[] = []
  let run: Pt[] = []
  let thick: number[] = []
  const end = (): void => {
    if (run.length >= 2) {
      let length = 0
      for (let i = 1; i < run.length; i++) length += Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y)
      // a stub shorter than it is wide is a speck, not a line
      if (length >= 2 * thinnest) out.push(ribbon(run, thick))
    }
    run = []
    thick = []
  }
  for (let i = 0; i < points.length; i++) {
    if (whole || wanted[i] >= thinnest / 2) {
      run.push(points[i])
      thick.push(Math.max(wanted[i], least))
    } else end()
  }
  end()
  return out
}

/** Round dots in rows, larger where more is to be engraved: the area of a dot follows the photo. */
export function halftone(ink: InkSampler, width: number, height: number, s: LineArtSettings): Drawn {
  const pitch = s.spacing
  if ((width * height) / (pitch * pitch) > MAX_MARKS * 1.3) throw new Error(`That would be more than ${MAX_MARKS.toLocaleString('en-US')} dots. Space them further apart.`)
  const turn = (s.angle * Math.PI) / 180
  const ux = Math.cos(turn)
  const uy = Math.sin(turn)
  const reach = Math.ceil(Math.hypot(width, height) / 2 / pitch) + 1
  const largest = Math.min(0.99, s.fullness) * pitch
  const dots: Dot[] = []
  const rings: Ring[] = []
  let marks = 0
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const x = width / 2 + (i * ux - j * uy) * pitch
      const y = height / 2 + (i * uy + j * ux) * pitch
      if (x < 0 || x > width || y < 0 || y > height) continue
      const d = largest * Math.sqrt(ink.at(x, y))
      if (d < s.thinnest * SAFELY) continue
      const r = d / 2
      marks++
      if (x - r >= 0 && x + r <= width && y - r >= 0 && y + r <= height) dots.push({ x, y, r })
      else rings.push(round(x, y, r))
    }
  }
  if (marks > MAX_MARKS) throw new Error(`That would be more than ${MAX_MARKS.toLocaleString('en-US')} dots. Space them further apart.`)
  return { dots, rings, marks }
}

/** A circle as a many-sided ring, for the few dots that the edge of the picture cuts. */
function round(cx: number, cy: number, r: number): Ring {
  const sides = Math.max(16, Math.ceil(r * 40))
  const ring: Ring = []
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * i) / sides
    ring.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  return ring
}

/** The stretch of an endless straight line that lies in the picture, as how far along it from its foot. */
function within(px: number, py: number, dx: number, dy: number, width: number, height: number): [number, number] | null {
  let t0 = -Infinity
  let t1 = Infinity
  const cut = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-12) return p >= lo && p <= hi
    const a = (lo - p) / d
    const b = (hi - p) / d
    t0 = Math.max(t0, Math.min(a, b))
    t1 = Math.min(t1, Math.max(a, b))
    return true
  }
  if (!cut(px, dx, 0, width) || !cut(py, dy, 0, height) || !(t1 - t0 > 1e-9)) return null
  return [t0, t1]
}

/**
 * Straight lines side by side in one direction. `wantedAt` says how thick the
 * photo asks a line to be at a place.
 */
function hatchLayer(width: number, height: number, pitch: number, degrees: number, thinnest: number, wantedAt: (x: number, y: number) => number, budget: { left: number }): Ring[] {
  const turn = (degrees * Math.PI) / 180
  const dx = Math.cos(turn)
  const dy = Math.sin(turn)
  const reach = Math.ceil(Math.hypot(width, height) / 2 / pitch) + 1
  const step = stepFor(pitch)
  const rings: Ring[] = []
  for (let k = -reach; k <= reach; k++) {
    // lines are counted from the middle of the picture, half a spacing off it, so that none lies on an edge by chance
    const off = (k + 0.5) * pitch
    const px = width / 2 - dy * off
    const py = height / 2 + dx * off
    const span = within(px, py, dx, dy, width, height)
    if (!span) continue
    const count = Math.max(1, Math.ceil((span[1] - span[0]) / step))
    budget.left -= count
    if (budget.left < 0) throw new Error(TOO_MANY_LINES)
    const points: Pt[] = []
    const wanted: number[] = []
    for (let i = 0; i <= count; i++) {
      const t = span[0] + ((span[1] - span[0]) * i) / count
      const p = { x: px + dx * t, y: py + dy * t }
      points.push(p)
      wanted.push(wantedAt(p.x, p.y))
    }
    rings.push(...ribbons(points, wanted, thinnest, false, thinnest * SAFELY))
  }
  return rings
}

/** Lines in one direction, thicker where more is to be engraved. */
export function hatch(ink: InkSampler, width: number, height: number, s: LineArtSettings): Drawn {
  const thickest = Math.min(0.98, s.fullness) * s.spacing
  const rings = hatchLayer(width, height, s.spacing, s.angle, s.thinnest, (x, y) => thickest * ink.at(x, y), { left: MOST_SAMPLES })
  return { dots: [], rings, marks: rings.length }
}

/** The directions crosshatch lines run in, in the order they are added as the photo gets darker. */
const CROSS_TURNS = [0, 90, 45, 135]

/**
 * Lines in several directions. The lightest parts have none, then lines in one
 * direction appear and thicken, then a second direction across them, and so on:
 * each direction takes one share of the way from nothing to everything.
 */
export function crosshatch(ink: InkSampler, width: number, height: number, s: LineArtSettings): Drawn {
  const layers = Math.min(CROSS_TURNS.length, Math.max(2, Math.round(s.layers)))
  const thickest = Math.min(0.9, s.fullness) * s.spacing
  const budget = { left: MOST_SAMPLES }
  const rings: Ring[] = []
  for (let layer = 0; layer < layers; layer++) {
    const from = layer / layers
    rings.push(
      ...hatchLayer(width, height, s.spacing, s.angle + CROSS_TURNS[layer], s.thinnest, (x, y) => thickest * Math.min(1, Math.max(0, (ink.at(x, y) - from) * layers)), budget)
    )
  }
  return { dots: [], rings, marks: rings.length }
}

/**
 * One line that winds outwards from the middle, thicker where more is to be
 * engraved. It is never broken: in the lightest parts it is as thin as the
 * laser draws. It fills the circle that fits in the picture, or goes on into
 * the corners, where the edge of the picture cuts its turns.
 */
export function spiral(ink: InkSampler, width: number, height: number, s: LineArtSettings): Drawn {
  const pitch = s.spacing
  const thickest = Math.max(s.thinnest * SAFELY, Math.min(0.98, s.fullness) * pitch)
  const cx = width / 2
  const cy = height / 2
  // the outer side of the last turn just touches the edge of the picture
  const last = s.corners ? Math.hypot(width, height) / 2 : Math.min(width, height) / 2 - thickest / 2
  const first = pitch / 2
  if (!(last > first)) return { dots: [], rings: [], marks: 0 }
  if ((Math.PI * last * last) / pitch / stepFor(pitch) > MOST_SAMPLES) throw new Error('That would be too long a line. Put its turns further apart.')
  const step = stepFor(pitch)
  const rings: Ring[] = []
  let points: Pt[] = []
  let wanted: number[] = []
  const end = (): void => {
    if (points.length >= 2) rings.push(...ribbons(points, wanted, s.thinnest, true, s.thinnest * SAFELY))
    points = []
    wanted = []
  }
  // a turn of the spiral moves outwards by one spacing
  let angle = (2 * Math.PI * first) / pitch
  const stop = (2 * Math.PI * last) / pitch
  for (;;) {
    const a = Math.min(angle, stop)
    const r = (pitch * a) / (2 * Math.PI)
    const x = cx + r * Math.cos(a)
    const y = cy + r * Math.sin(a)
    // in the corners only what lies in the picture, and a little past its edge, is drawn
    if (x > -pitch && x < width + pitch && y > -pitch && y < height + pitch) {
      points.push({ x, y })
      wanted.push(thickest * ink.at(x, y))
    } else end()
    if (angle >= stop) break
    angle += step / Math.max(r, first)
  }
  end()
  return { dots: [], rings, marks: rings.length }
}
