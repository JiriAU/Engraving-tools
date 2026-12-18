/**
 * How long the laser runs for a drawing. Engraving goes row by row across the
 * filled shapes, so its time follows from the area the head sweeps, the lines
 * per cm and the speed; lines are followed once per pass, so theirs follows
 * from their length. Speeding up, slowing down and the moves between shapes
 * are left out: the estimate comes out short, by about the same share every
 * time, which is what the correction learned from real jobs is for.
 */

import { type Pt, type Subpath, cubicsOf, evalCubic } from '../bezier/cubic'
import { CUT_COLOR, CUT_LAST_COLOR, CUT_SECOND_COLOR, GUIDE_COLOR, normalizeColor } from '../svg/laser'
import { applyMatrix } from '../svg/transform'
import type { FlatDoc, FlatNode } from '../svg/types'
import type { ArtworkLayer, ArtworkMeasure, LaserSteps, LayerJob, LayerKind, TimingSample } from './types'

const MM_PER_INCH = 25.4
/** chords a curve is measured with */
const CHORDS = 12
/** rows a fill is sampled at, millimetres apart, and the most rows a layer is given */
const ROW = 0.2
const MAX_ROWS = 6000
/** real jobs the correction is worked out from */
export const SAMPLES_KEPT = 8

function straight(a: Pt, c1: Pt, c2: Pt, b: Pt): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-9) return Math.hypot(c1.x - a.x, c1.y - a.y) < 1e-9 && Math.hypot(c2.x - a.x, c2.y - a.y) < 1e-9
  const off = (p: Pt): number => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len
  return off(c1) < 1e-6 && off(c2) < 1e-6
}

/** The points of a subpath, curves as short chords, scaled to millimetres. */
function pointsOf(sp: Subpath, toMm: number): Pt[] {
  const out: Pt[] = [{ x: sp.start.x * toMm, y: sp.start.y * toMm }]
  for (const c of cubicsOf(sp)) {
    const n = straight(c[0], c[1], c[2], c[3]) ? 1 : CHORDS
    for (let k = 1; k <= n; k++) {
      const p = k === n ? c[3] : evalCubic(c, k / n)
      out.push({ x: p.x * toMm, y: p.y * toMm })
    }
  }
  return out
}

function lengthOf(points: Pt[], closed: boolean): number {
  let sum = 0
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  if (closed && points.length > 1) sum += Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y)
  return sum
}

/** The area swept to engrave shapes: every row from its first ink to its last. */
function sweptArea(shapes: Pt[][]): number {
  let minY = Infinity
  let maxY = -Infinity
  for (const shape of shapes) {
    for (const p of shape) {
      if (p.y < minY) minY = p.y
      if (p.y > maxY) maxY = p.y
    }
  }
  if (!(maxY > minY)) return 0
  const pitch = Math.max(ROW, (maxY - minY) / MAX_ROWS)
  const rows = Math.max(1, Math.ceil((maxY - minY) / pitch))
  const first = new Float64Array(rows).fill(Infinity)
  const last = new Float64Array(rows).fill(-Infinity)
  for (const shape of shapes) {
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i]
      // a filled shape is closed whether its path says so or not
      const b = shape[(i + 1) % shape.length]
      if (a.y === b.y) continue
      const lo = Math.min(a.y, b.y)
      const hi = Math.max(a.y, b.y)
      const from = Math.max(0, Math.ceil((lo - minY) / pitch - 0.5))
      const to = Math.min(rows - 1, Math.floor((hi - minY) / pitch - 0.5))
      for (let k = from; k <= to; k++) {
        const y = minY + (k + 0.5) * pitch
        const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
        if (x < first[k]) first[k] = x
        if (x > last[k]) last[k] = x
      }
    }
  }
  let sum = 0
  for (let k = 0; k < rows; k++) if (last[k] > first[k]) sum += (last[k] - first[k]) * pitch
  return sum
}

const CUT_COLORS = [CUT_COLOR, CUT_SECOND_COLOR, CUT_LAST_COLOR]

/** What a layer is most likely for, by the colours this app's own files use. */
export function usualJob(kind: LayerKind, color: string): LayerJob {
  if (kind !== 'line') return 'engrave'
  if (CUT_COLORS.includes(color)) return 'cut'
  if (color === GUIDE_COLOR) return 'ignore'
  return 'score'
}

/** Measure a drawing at its real size: its lines and its fills, colour by colour. */
export function measureArtwork(doc: FlatDoc, name: string): ArtworkMeasure {
  const toMm = doc.physicalMm && doc.artboard.width > 0 ? doc.physicalMm.width / doc.artboard.width : MM_PER_INCH / 96
  const lines = new Map<string, number>()
  const fills = new Map<string, Pt[][]>()
  let pictures = 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const see = (p: Pt): void => {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') {
      n.children.forEach(visit)
      return
    }
    if (n.type === 'image') {
      const corners = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 }
      ].map((p) => {
        const q = applyMatrix(n.matrix, p)
        return { x: q.x * toMm, y: q.y * toMm }
      })
      corners.forEach(see)
      pictures += sweptArea([corners])
      return
    }
    const fill = n.style.fill === null ? null : normalizeColor(n.style.fill)
    const stroke = n.style.stroke === null ? null : normalizeColor(n.style.stroke)
    if (fill === null && stroke === null) return
    for (const sp of n.subpaths) {
      const points = pointsOf(sp, toMm)
      points.forEach(see)
      if (stroke !== null) lines.set(stroke, (lines.get(stroke) ?? 0) + lengthOf(points, sp.closed))
      if (fill !== null && points.length > 2) {
        const list = fills.get(fill) ?? []
        list.push(points)
        fills.set(fill, list)
      }
    }
  }
  visit(doc.root)

  const layers: ArtworkLayer[] = []
  for (const [color, shapes] of fills) {
    const swept = sweptArea(shapes)
    if (swept > 0) layers.push({ color, kind: 'fill', length: 0, swept, job: usualJob('fill', color) })
  }
  if (pictures > 0) layers.push({ color: '', kind: 'image', length: 0, swept: pictures, job: 'engrave' })
  for (const [color, length] of lines) {
    if (length > 0) layers.push({ color, kind: 'line', length, swept: 0, job: usualJob('line', color) })
  }
  const seen = maxX >= minX && maxY >= minY
  return { name, width: seen ? maxX - minX : 0, height: seen ? maxY - minY : 0, layers }
}

export interface RunTime {
  engrave: number
  score: number
  cut: number
  total: number
}

function pace(speed: number, passes: number): number {
  return speed > 0 ? Math.max(1, Math.round(passes)) / speed : 0
}

/** Seconds one run takes by the plain sums, before any correction. */
export function rawSeconds(measure: ArtworkMeasure, steps: LaserSteps): RunTime {
  const time: RunTime = { engrave: 0, score: 0, cut: 0, total: 0 }
  for (const layer of measure.layers) {
    if (layer.job === 'ignore') continue
    if (layer.kind === 'line') {
      if (layer.job === 'engrave') continue
      time[layer.job] += layer.length * pace(steps[layer.job].speed, steps[layer.job].passes)
    } else if (layer.job === 'engrave') {
      // every row is as long as the sweep is wide, and there are lines per cm of them in a centimetre
      time.engrave += layer.swept * (Math.max(0, steps.engrave.linesPerCm) / 10) * pace(steps.engrave.speed, steps.engrave.passes)
    }
  }
  time.total = time.engrave + time.score + time.cut
  return time
}

/** What the plain sums are multiplied by: how much longer real jobs took, over the last few that were timed. */
export function correction(samples: TimingSample[]): number {
  const kept = samples.slice(-SAMPLES_KEPT)
  const raw = kept.reduce((sum, s) => sum + s.raw, 0)
  const actual = kept.reduce((sum, s) => sum + s.actual, 0)
  if (!(raw > 0 && actual > 0)) return 1
  return Math.min(10, Math.max(0.2, actual / raw))
}

/** Add a job that was timed. One whose numbers make no sense changes nothing. */
export function learn(samples: TimingSample[], raw: number, actual: number): TimingSample[] {
  if (!(Number.isFinite(raw) && Number.isFinite(actual) && raw > 0 && actual > 0)) return samples
  return [...samples, { raw, actual }].slice(-SAMPLES_KEPT)
}
