/**
 * Slice forms: a 3D shape cut into flat slices in two directions that slot
 * into each other crosswise, into a model that looks solid.
 *
 * The model stands on z = 0 with its middle over x = 0, y = 0. Slices of the
 * first set (A) lie in planes x = constant and are drawn with y across and z
 * up; slices of the second set (b) lie in planes y = constant, with x across
 * and z up. Where an A slice and a b slice cross, the model is cut along a
 * vertical line; for each stretch of that line inside the model, the A slice
 * has a slot from the top of the stretch down to its middle and the b slice
 * one from the bottom up to the middle, so the b slices go on from above.
 *
 * Every slice is numbered with score lines in plain segment figures, so the
 * model can be put together: A1 is the slice nearest x = minimum, b1 the one
 * nearest y = minimum.
 */

import type { Pt, Subpath } from '../bezier/cubic'
import { lineSeg } from '../bezier/cubic'
import { type CrateSheets, type SheetOptions, packPieces } from '../crate/sheets'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, evenOddRegion, grow, piecesOf, regionArea, regionBounds, roomyPoint, subtract } from '../shape/region'
import { cutStyle, scoreStyle } from '../svg/laser'
import type { FlatNode } from '../svg/types'
import { type BuiltIn, type Mesh, type SliceAxis, builtInSolid, meshBounds, placeMesh, sliceMesh, sliceSolid } from './mesh'

export type SliceShape = { builtIn: BuiltIn } | { mesh: Mesh; yUp: boolean }

export interface SliceFormOptions {
  shape: SliceShape
  /** the model's largest size */
  size: number
  /** how many slices in each set */
  across: number
  along: number
  material: { thickness: number; kerf: number }
  fit: number
}

export interface Slice {
  name: string
  axis: SliceAxis
  /** where its plane is */
  at: number
  /** across and up, y upward */
  face: Region
  /** the number, as score lines, in the same frame */
  label: Subpath[]
  pieces: number
}

export interface SliceForm {
  slices: Slice[]
  /** the model's size along x, y and z */
  size: [number, number, number]
  thickness: number
  warnings: string[]
}

/** Each slot goes this much past the middle of its stretch, so the two slices meet without bottoming out. */
const PAST = 0.3
/** Bits of a slice smaller than this, in square millimetres, are left out. */
const CRUMB = 25

const mm = (v: number): string => String(+v.toFixed(1))

/** The stretches of the vertical line across = u that lie inside a region, from the bottom up. */
export function lineStretches(region: Region, u: number): [number, number][] {
  const hits: number[] = []
  for (const ring of region) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      if (a.x <= u !== b.x <= u) hits.push(a.y + ((b.y - a.y) * (u - a.x)) / (b.x - a.x))
    }
  }
  hits.sort((p, q) => p - q)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]])
  return out
}

function common(a: [number, number][], b: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [a0, a1] of a) for (const [b0, b1] of b) if (Math.min(a1, b1) > Math.max(a0, b0)) out.push([Math.max(a0, b0), Math.min(a1, b1)])
  return out.sort((p, q) => p[0] - q[0])
}

const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 }
]

/** Plain segment figures: which of the seven bars each character lights (top, top right, bottom right, bottom, bottom left, top left, middle). */
const BARS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  A: 'abcefg',
  b: 'cdefg'
}

/** Text in segment figures `h` high, centred on a point, y upward. */
export function segmentText(text: string, centre: Pt, h: number): Subpath[] {
  const w = 0.55 * h
  const gap = 0.3 * h
  const total = text.length * w + (text.length - 1) * gap
  const out: Subpath[] = []
  let x = centre.x - total / 2
  const y = centre.y - h / 2
  for (const ch of text) {
    const bars = BARS[ch] ?? ''
    const ends: Record<string, [Pt, Pt]> = {
      a: [{ x, y: y + h }, { x: x + w, y: y + h }],
      b: [{ x: x + w, y: y + h }, { x: x + w, y: y + h / 2 }],
      c: [{ x: x + w, y: y + h / 2 }, { x: x + w, y }],
      d: [{ x, y }, { x: x + w, y }],
      e: [{ x, y }, { x, y: y + h / 2 }],
      f: [{ x, y: y + h / 2 }, { x, y: y + h }],
      g: [{ x, y: y + h / 2 }, { x: x + w, y: y + h / 2 }]
    }
    for (const bar of bars) {
      const [p, q] = ends[bar]
      out.push({ start: p, segs: [lineSeg(p, q)], closed: false })
    }
    x += w + gap
  }
  return out
}

export function makeSliceForm(o: SliceFormOptions): SliceForm {
  const t = o.material.thickness
  if (!(t > 0)) throw new Error('The material needs a thickness.')
  if (!(o.size > 0)) throw new Error('The model needs a size.')
  const na = Math.round(o.across)
  const nb = Math.round(o.along)
  if (!(na >= 1 && na <= 40 && nb >= 1 && nb <= 40)) throw new Error('Ask for 1 to 40 slices each way.')
  const warnings: string[] = []

  // the shape, placed, and how to cut it
  let cut: (axis: SliceAxis, at: number) => Ring[]
  let box: { min: number[]; max: number[] }
  let open = 0
  if ('builtIn' in o.shape) {
    const solid = builtInSolid(o.shape.builtIn, o.size)
    cut = (axis, at) => sliceSolid(solid, axis, at)
    box = solid.box
  } else {
    const mesh = placeMesh(o.shape.mesh, o.shape.yUp, o.size)
    cut = (axis, at) => {
      const s = sliceMesh(mesh, axis, at)
      open += s.open
      return s.rings
    }
    box = meshBounds(mesh)
  }
  const size: [number, number, number] = [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]]
  const stepA = size[0] / na
  const stepB = size[1] / nb
  if (stepA < 2 * t || stepB < 2 * t) throw new Error(`The slices would stand closer than twice the material's thickness. Use fewer of them, or make the model larger.`)
  const xs = Array.from({ length: na }, (_, i) => box.min[0] + (i + 0.5) * stepA)
  const ys = Array.from({ length: nb }, (_, j) => box.min[1] + (j + 0.5) * stepB)
  const facesA = xs.map((x) => evenOddRegion(cut('x', x)))
  const facesB = ys.map((y) => evenOddRegion(cut('y', y)))
  if (open > 0) warnings.push('The model has holes in its surface: some outlines may be missing.')

  // the slots where the two sets cross
  const slotsA: Ring[][] = facesA.map(() => [])
  const slotsB: Ring[][] = facesB.map(() => [])
  const reach = 3 * t + 2
  xs.forEach((x, i) => {
    ys.forEach((y, j) => {
      const stretches = common(lineStretches(facesA[i], y), lineStretches(facesB[j], x))
      stretches.forEach(([z0, z1], k) => {
        const mid = (z0 + z1) / 2
        const above = k + 1 < stretches.length ? (z1 + stretches[k + 1][0]) / 2 : z1 + reach
        const below = k > 0 ? (z0 + stretches[k - 1][1]) / 2 : z0 - reach
        slotsA[i].push(rect(y - t / 2, mid - PAST, y + t / 2, Math.min(above, z1 + reach)))
        slotsB[j].push(rect(x - t / 2, Math.max(below, z0 - reach), x + t / 2, mid + PAST))
      })
    })
  })

  const slices: Slice[] = []
  const finish = (name: string, axis: SliceAxis, at: number, face: Region, slots: Ring[]): void => {
    if (face.length === 0) return
    const cutOut = slots.length ? subtract(face, slots) : face
    const kept = piecesOf(cutOut).filter((p) => regionArea(p) >= CRUMB)
    if (kept.length === 0) return
    const whole = kept.flat()
    if (kept.length > 1) warnings.push(`Slice ${name} falls into ${kept.length} pieces: glue each into its place.`)
    const h = Math.min(6, Math.max(2.5, Math.sqrt(regionArea(kept[0])) / 8))
    const spot = roomyPoint(kept.reduce((a, p) => (regionArea(p) > regionArea(a) ? p : a)), h)
    const label = spot ? segmentText(name, spot, h) : []
    slices.push({ name, axis, at, face: whole, label, pieces: kept.length })
  }
  facesA.forEach((f, i) => finish(`A${i + 1}`, 'x', xs[i], f, slotsA[i]))
  facesB.forEach((f, j) => finish(`b${j + 1}`, 'y', ys[j], f, slotsB[j]))
  if (slices.length === 0) throw new Error('The slices cut nothing: the model may be empty or open.')
  if (na < 2 || nb < 2) warnings.push('With a single slice one way, the model wobbles: two or more each way hold it square.')
  if (slices.some((s) => s.label.length === 0)) warnings.push('Some slices are too thin for their numbers: they are drawn without.')
  const thin = Math.min(...slices.map((s) => regionArea(s.face) / Math.max(1, regionBounds(s.face)?.height ?? 1)))
  if (thin < 3 * t) warnings.push(`Some slices are very narrow (${mm(thin)} mm on average): they break easily. Use thicker material or fewer slices.`)
  return { slices, size, thickness: t, warnings }
}

/** The slices laid out on sheets: cut lines grown for the kerf and the fit, numbers scored. */
export function sliceSheets(form: SliceForm, kerf: number, fit: number, o: SheetOptions): CrateSheets {
  const pieces = form.slices.map((s) => {
    const grown = grow(s.face, kerf / 2 - fit / 2)
    const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
    return { name: s.name, slice: s, box: b, width: b.width, height: b.height }
  })
  const spots = packPieces(pieces, o)
  const sheets = spots.map((list) => {
    const cuts: FlatNode[] = []
    const scores: FlatNode[] = []
    for (const spot of list) {
      const p = pieces[spot.piece]
      // y upward in the slice to y downward on the sheet, its box at the spot, turned a quarter where packed so
      const map = (q: Pt): Pt => {
        const x = q.x - p.box.x
        const y = p.box.y + p.box.height - q.y
        return spot.turned ? { x: spot.x + p.height - y, y: spot.y + x } : { x: spot.x + x, y: spot.y + y }
      }
      const grown = grow(p.slice.face, kerf / 2 - fit / 2)
      cuts.push({ type: 'path', subpaths: regionToCurves(grown.map((ring) => ring.map(map))), style: cutStyle() })
      if (p.slice.label.length)
        scores.push({
          type: 'path',
          subpaths: p.slice.label.map((sp) => ({ start: map(sp.start), segs: sp.segs.map((g) => ({ c1: map(g.c1), c2: map(g.c2), p: map(g.p) })), closed: false })),
          style: scoreStyle()
        })
    }
    const parts = list.map((spot) => ({ name: pieces[spot.piece].name, count: 1 }))
    return {
      group: {
        type: 'group' as const,
        children: [
          { type: 'group' as const, id: 'score', label: 'Score: numbers', children: scores },
          { type: 'group' as const, id: 'cut', label: 'Cut', children: cuts }
        ]
      },
      page: { x: 0, y: 0, width: o.width, height: o.height },
      parts
    }
  })
  const area = form.slices.reduce((a, s) => a + regionArea(s.face), 0)
  return { sheets, used: sheets.length ? area / (sheets.length * o.width * o.height) : 0 }
}

/** The slices in their places for the 3D view, the b slices lifted `lift` to show how they go on. */
export function assembleSlices(form: SliceForm, lift = 0): { face: Region; origin: [number, number, number]; u: [number, number, number]; v: [number, number, number]; w: [number, number, number] }[] {
  const t = form.thickness
  return form.slices.map((s) =>
    s.axis === 'x'
      ? { face: s.face, origin: [s.at - t / 2, 0, 0], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] }
      : { face: s.face, origin: [0, s.at - t / 2, lift], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] }
  )
}
