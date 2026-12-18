/**
 * The kerf test piece: a plate with a row of slots along the top and another
 * down the side, a little narrower from one slot to the next, and a loose tab
 * of the same material to try in them.
 *
 * A laser removes a strip of material as wide as its beam, the kerf, centred
 * on the line it follows. A slot drawn `w` wide therefore comes out `w + kerf`
 * wide. The slot the material fits snugly is the one drawn at the thickness
 * less the kerf, so its allowance is the kerf.
 *
 * The beam is not always round, so the kerf can differ between the two
 * directions. The top row measures it across the sheet (X), the side row
 * along it (Y).
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'
import { digitText } from '../svg/digits'
import { cutStyle, scoreStyle } from '../svg/laser'
import type { FlatGroup, Rect } from '../svg/types'

export interface GaugeOptions {
  /** thickness of the material, measured */
  thickness: number
  /** smallest and largest allowance to try, and the step between slots */
  from: number
  to: number
  step: number
}

export interface GaugeSlot {
  /** the number marked beside the slot, from 1 */
  label: number
  /** how much narrower than the material the slot is drawn */
  allowance: number
  /** drawn width of the slot */
  width: number
}

export interface Gauge {
  /** score marks first, then the tab, then the plate, so nothing is marked on a loose piece */
  group: FlatGroup
  /** everything, for the size of the file */
  bounds: Rect
  plate: Rect
  tab: Rect
  slots: GaugeSlot[]
  /** how deep the slots go into the plate */
  depth: number
}

export const MAX_SLOTS = 20

/** The slots of a test piece. Throws a readable message when the settings make no sense. */
export function gaugeSlots(o: GaugeOptions): GaugeSlot[] {
  if (!(o.thickness > 0)) throw new Error('Enter the thickness of the material.')
  if (!(o.step > 0)) throw new Error('The step between slots must be more than zero.')
  if (!(o.to > o.from)) throw new Error('The largest allowance must be more than the smallest.')
  const count = Math.round((o.to - o.from) / o.step) + 1
  if (count > MAX_SLOTS) throw new Error(`That makes ${count} slots. Use a larger step or a smaller range (${MAX_SLOTS} at most).`)
  if (o.thickness - o.to < 0.2) throw new Error('The largest allowance must be smaller than the material thickness.')
  const slots: GaugeSlot[] = []
  for (let i = 0; i < count; i++) {
    // rounded so 0.1 + 0.2 style errors do not show up in labels and files
    const allowance = +(o.from + i * o.step).toFixed(4)
    slots.push({ label: i + 1, allowance, width: +(o.thickness - allowance).toFixed(4) })
  }
  return slots
}

function closed(points: Pt[]): Subpath {
  const segs = points.slice(1).map((p, i) => lineSeg(points[i], p))
  return { start: points[0], segs, closed: true }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

export function kerfGauge(o: GaugeOptions): Gauge {
  const slots = gaugeSlots(o)
  const n = slots.length
  const widest = Math.max(...slots.map((s) => s.width))
  // Teeth wide enough not to snap off, slots deep enough to feel the fit.
  const tooth = Math.max(6, 1.5 * o.thickness)
  const depth = clamp(3 * o.thickness, 8, 20)
  const pitch = widest + tooth
  const centre = (i: number): number => tooth + i * pitch + widest / 2
  const run = tooth + n * pitch
  const W = run + depth
  const H = run
  const labelH = 3

  // One outline, clockwise from the top-left corner, with the slots as notches.
  const outline: Pt[] = [{ x: 0, y: 0 }]
  slots.forEach((s, i) => {
    const a = centre(i) - s.width / 2
    const b = centre(i) + s.width / 2
    outline.push({ x: a, y: 0 }, { x: a, y: depth }, { x: b, y: depth }, { x: b, y: 0 })
  })
  outline.push({ x: W, y: 0 })
  slots.forEach((s, i) => {
    const a = centre(i) - s.width / 2
    const b = centre(i) + s.width / 2
    outline.push({ x: W, y: a }, { x: W - depth, y: a }, { x: W - depth, y: b }, { x: W, y: b })
  })
  outline.push({ x: W, y: H }, { x: 0, y: H })

  const marks: Subpath[] = []
  slots.forEach((s, i) => {
    marks.push(...digitText(String(s.label), centre(i), depth + 2, labelH, 'center'))
    marks.push(...digitText(String(s.label), W - depth - 2, centre(i) - labelH / 2, labelH, 'right'))
  })
  // Which row is which, and the thickness the piece was made for.
  marks.push(...digitText('X', 1, depth + 2, labelH))
  marks.push(...digitText('Y', W - depth - 2, 1, labelH, 'right'))
  marks.push(...digitText(o.thickness.toFixed(2), 4, H - 8, 4))

  const tab: Rect = { x: W + 4, y: 0, width: 15, height: Math.min(40, Math.max(H, 25)) }
  const tabPath = closed([
    { x: tab.x, y: tab.y },
    { x: tab.x + tab.width, y: tab.y },
    { x: tab.x + tab.width, y: tab.y + tab.height },
    { x: tab.x, y: tab.y + tab.height }
  ])

  return {
    group: {
      type: 'group',
      id: 'kerf-gauge',
      children: [
        { type: 'path', id: 'marks', subpaths: marks, style: scoreStyle() },
        { type: 'path', id: 'tab', subpaths: [tabPath], style: cutStyle() },
        { type: 'path', id: 'plate', subpaths: [closed(outline)], style: cutStyle() }
      ]
    },
    bounds: { x: 0, y: 0, width: tab.x + tab.width, height: Math.max(H, tab.height) },
    plate: { x: 0, y: 0, width: W, height: H },
    tab,
    slots,
    depth
  }
}
