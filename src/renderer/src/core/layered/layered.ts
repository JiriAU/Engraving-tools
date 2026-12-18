/**
 * Layered art: a design in a few colours becomes sheets that are cut one a
 * layer and stacked, the back one first, for shadow boxes and layered
 * mandalas. The colours are taken as they are seen from above, and the
 * drawing order is the stacking order: what is drawn first is at the back.
 *
 * - Solid under: a sheet also has the area of every sheet in front of it, so
 *   each part sits on material and the stack is glued flat.
 * - Open under: a sheet is only its own colours and the frame. It suits a
 *   frame with spacers, where every part hangs on the frame.
 *
 * The sheets line up by a frame they all share, by holes through all of them
 * for pins, or by eye. A small number goes on every sheet, where the next
 * sheet covers it.
 *
 * Millimetres, y downward.
 */

import type { Pt } from '../bezier/cubic'
import { thinParts } from '../shape/cutOutline'
import { regionToCurves } from '../shape/fitCurves'
import type { InlayColour } from '../shape/inlay'
import { type Region, circle, grow, overlap, regionBounds, regionToSubpaths, ringContains, roomyPoint, subtract, unite, withoutHoles } from '../shape/region'
import { digitText, textWidth } from '../svg/digits'
import { cutStyle, guideStyle, scoreStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type Under = 'solid' | 'open'
export type FrameShape = 'rectangle' | 'circle'
export type LayerNumbers = 'hidden' | 'guide' | 'none'

export type Alignment =
  | {
      kind: 'frame'
      shape: FrameShape
      /** how wide the frame is, outside the design */
      width: number
      /** the back sheet fills the whole frame */
      solidBack: boolean
      /** frames without a design between two layers, for depth */
      spacers: number
    }
  | { kind: 'holes'; count: number; diameter: number }
  | { kind: 'none' }

export interface LayeredOptions {
  /** for every colour of the design, its layer, counted from 0 at the back, or null to leave it out; layers no colour is in are skipped */
  layerOf: (number | null)[]
  under: Under
  align: Alignment
  numbers: LayerNumbers
  /** parts narrower than this are reported */
  minWidth: number
}

export interface LayerLabel {
  x: number
  y: number
  /** height of the digits */
  height: number
  /** under the next sheet, where it can be lasered without showing */
  hidden: boolean
}

export interface Layer {
  /** from 1 at the back */
  number: number
  /** places of the design's colours that are in it */
  colours: number[]
  /** the colour it is shown in: that of its first colour */
  color: string
  /** the finished sheet, alignment holes and all */
  region: Region
  /** how many separate pieces it comes out in */
  pieces: number
  /** places narrower than the limit */
  thin: Region
  label: LayerLabel | null
}

export interface Layered {
  /** from the back to the front */
  layers: Layer[]
  /** a spacer, the frame alone; null without spacers */
  spacer: Region | null
  /** spacers between two layers */
  spacersBetween: number
  /** centres of the alignment holes, the same in every sheet */
  holes: Pt[]
  /** said when not every alignment hole asked for could be placed */
  holeNote: string | null
  /** the outer edge every sheet shares, when there is a frame */
  outline: Region | null
  /** the area of every sheet together */
  sheet: Rect
  /** the area every saved file shares, so the sheets lie on top of each other */
  page: Rect
}

/** More layers than this is not a design for layering. */
export const MAX_LAYERS = 12
/** Room around the sheets on the saved pages. */
export const PAGE_MARGIN = 2
/** Material left around an alignment hole. */
export const HOLE_RIM = 1.5
/** How far the frame reaches into the design, so that parts that only touch its edge are joined to it. */
const OVERLAP = 0.05
/** Gaps and slivers narrower than twice this are closed up or dropped: they come from colours that meet, and no laser cuts them. */
const TIDY = 0.05
/** Heights tried for a layer's number, largest first. */
const LABEL_HEIGHTS = [4, 3, 2.5, 2]

function tidy(region: Region): Region {
  return grow(grow(grow(grow(region, TIDY), -TIDY), -TIDY), TIDY)
}

function rect(x: number, y: number, width: number, height: number): Region {
  return [
    [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height }
    ]
  ]
}

function inside(region: Region, p: Pt): boolean {
  return region.reduce((n, ring) => n + (ringContains(ring, p) ? 1 : 0), 0) % 2 === 1
}

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Up to `count` points of the region, as far apart as they come and at least
 * `apart` from each other. One point goes as near the middle as it can.
 */
export function spreadPoints(room: Region, count: number, apart: number, middle: Pt): Pt[] {
  const all = room.flat()
  if (all.length === 0 || count < 1) return []
  // the edge of a region is a fine enough list of places; a long one is thinned
  const step = Math.ceil(all.length / 1500)
  const pts = all.filter((_, i) => i % step === 0)
  const nearest = (): Pt => (inside(room, middle) ? middle : pts.reduce((best, p) => (dist(p, middle) < dist(best, middle) ? p : best)))
  if (count === 1) return [nearest()]
  let a = pts[0]
  let b = pts[0]
  let far = -1
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = dist(pts[i], pts[j])
      if (d > far) {
        far = d
        a = pts[i]
        b = pts[j]
      }
    }
  }
  if (far < apart) return [nearest()]
  const chosen = [a, b]
  while (chosen.length < count) {
    let best: Pt | null = null
    let room = -1
    for (const p of pts) {
      const d = Math.min(...chosen.map((q) => dist(p, q)))
      if (d > room) {
        room = d
        best = p
      }
    }
    if (!best || room < apart) break
    chosen.push(best)
  }
  return chosen
}

function labelIn(region: Region, text: string, hidden: boolean): LayerLabel | null {
  for (const height of LABEL_HEIGHTS) {
    const at = roomyPoint(region, Math.hypot(textWidth(text, height), height) / 2 + 0.5)
    if (at) return { x: at.x, y: at.y, height, hidden }
  }
  return null
}

/** Throws, in words for the user, when nothing can be made. */
export function layered(colours: InlayColour[], o: LayeredOptions): Layered {
  const layerOf = colours.map((_, i) => o.layerOf[i] ?? null)
  const used = [...new Set(layerOf.filter((l): l is number => l !== null && l >= 0))].sort((a, b) => a - b)
  if (used.length === 0) throw new Error('No colour is in a layer. Put at least one colour in a layer.')
  if (used.length > MAX_LAYERS) throw new Error(`That makes ${used.length} layers. Up to ${MAX_LAYERS} can be stacked: put some colours together in one layer.`)
  const groups = used.map((l) => colours.map((_, i) => i).filter((i) => layerOf[i] === l))
  const own = groups.map((g) => unite(...g.map((i) => colours[i].region)))
  const all = unite(...own)
  const box = regionBounds(all)
  if (!box || box.width <= 0 || box.height <= 0) throw new Error('Nothing of the design is left in the layers.')
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }

  let outline: Region | null = null
  let band: Region = []
  if (o.align.kind === 'frame') {
    const w = o.align.width
    if (!(w > 0)) throw new Error('Give the frame a width.')
    if (o.align.shape === 'rectangle') {
      outline = rect(box.x - w, box.y - w, box.width + 2 * w, box.height + 2 * w)
      band = subtract(outline, rect(box.x + OVERLAP, box.y + OVERLAP, box.width - 2 * OVERLAP, box.height - 2 * OVERLAP))
    } else {
      // round the middle of the design, just wide enough to take all of it
      const r = Math.max(...all.flat().map((p) => dist(p, middle)))
      outline = [circle(middle.x, middle.y, r + w)]
      band = subtract(outline, [circle(middle.x, middle.y, r - OVERLAP)])
    }
  }

  let sheets = own.map((_, k) => {
    if (k === 0 && outline && o.align.kind === 'frame' && o.align.solidBack) return unite(outline)
    // colours that meet leave hairline slits where they are put together; tidying closes them
    const design = tidy(unite(...(o.under === 'solid' ? own.slice(k) : [own[k]])))
    return band.length > 0 ? unite(design, band) : design
  })

  let holes: Pt[] = []
  let holeNote: string | null = null
  if (o.align.kind === 'holes') {
    const d = o.align.diameter
    if (!(d > 0)) throw new Error('Give the alignment holes a size.')
    const count = Math.max(1, Math.round(o.align.count))
    const common = sheets.slice(1).reduce((acc, s) => overlap(acc, s), sheets[0])
    holes = spreadPoints(grow(common, -(d / 2 + HOLE_RIM)), count, d + HOLE_RIM, middle)
    if (holes.length === 0) {
      holeNote = `No place is in every layer with room for a ${+d.toFixed(2)} mm hole. Use a frame, smaller holes, or line the layers up by eye.`
    } else if (holes.length < count) {
      holeNote = `There is room for ${holes.length === 1 ? 'only one hole' : `only ${holes.length} holes`} in the part every layer shares.${holes.length === 1 ? ' The layers can turn about one pin: glue them while they are lined up.' : ''}`
    }
    const punch = holes.map((p) => circle(p.x, p.y, d / 2))
    if (punch.length > 0) sheets = sheets.map((s) => subtract(s, punch))
  }

  const spacersBetween = o.align.kind === 'frame' && used.length > 1 ? Math.max(0, Math.round(o.align.spacers)) : 0
  const spacer = spacersBetween > 0 ? band : null

  const layers = sheets.map((region, k): Layer => {
    const text = String(k + 1)
    let label: LayerLabel | null = null
    if (o.numbers !== 'none') {
      // what lies right on top of this sheet hides its number
      const cover = k + 1 < sheets.length ? (spacer ?? sheets[k + 1]) : []
      if (o.numbers === 'hidden' && cover.length > 0) label = labelIn(overlap(region, cover), text, true)
      label ??= labelIn(region, text, false)
    }
    return {
      number: k + 1,
      colours: groups[k],
      color: colours[groups[k][0]].color,
      region,
      pieces: withoutHoles(region).length,
      thin: thinParts(region, o.minWidth),
      label
    }
  })

  const sheet = regionBounds(unite(...sheets)) ?? box
  const page = { x: sheet.x - PAGE_MARGIN, y: sheet.y - PAGE_MARGIN, width: sheet.width + 2 * PAGE_MARGIN, height: sheet.height + 2 * PAGE_MARGIN }
  return { layers, spacer, spacersBetween, holes, holeNote, outline, sheet, page }
}

/** How many spacers the whole stack takes. */
export function spacerCount(made: Layered): number {
  return made.spacersBetween * Math.max(0, made.layers.length - 1)
}

/** The layer's number as lines, upright, with its middle at the label's place. */
function numberLines(layer: Layer): FlatNode | null {
  const at = layer.label
  if (!at) return null
  const subpaths = digitText(String(layer.number), at.x, at.y - at.height / 2, at.height, 'center')
  return at.hidden
    ? { type: 'group', id: 'score', label: 'Score', children: [{ type: 'path', subpaths, style: scoreStyle() }] }
    : { type: 'group', id: 'guide', label: 'Guide', children: [{ type: 'path', subpaths, style: guideStyle() }] }
}

export interface LayerFiles {
  /** from the back to the front */
  layers: FlatGroup[]
  spacer: FlatGroup | null
}

/** One file a layer, and one for the spacer, all on the same page: the sheet cut in red and its number scored in blue, or as a green guide where it would show. */
export function layerFiles(made: Layered): LayerFiles {
  const cut = (region: Region): FlatNode => ({ type: 'group', id: 'cut', label: 'Cut', children: [{ type: 'path', subpaths: regionToCurves(region), style: cutStyle() }] })
  return {
    layers: made.layers.map((layer) => {
      const children: FlatNode[] = [cut(layer.region)]
      const number = numberLines(layer)
      if (number) children.push(number)
      return { type: 'group', children }
    }),
    spacer: made.spacer ? { type: 'group', children: [cut(made.spacer)] } : null
  }
}

/** Colour that marks places too thin to last, in the preview. */
export const LAYER_THIN_COLOR = '#ff9500'

/** The stack seen from the front: every sheet in its colour, each with a soft shadow on the one behind. For the preview only. */
export function frontView(made: Layered, showThin: boolean): FlatGroup {
  const children: FlatNode[] = []
  const drop = 0.7 * (1 + made.spacersBetween)
  made.layers.forEach((layer, k) => {
    if (k > 0) {
      const shadow = regionToSubpaths(layer.region.map((ring) => ring.map((p) => ({ x: p.x + drop, y: p.y + drop }))))
      children.push({ type: 'path', subpaths: shadow, style: { fill: '#000000', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 0.28, extra: {} } })
    }
    children.push({
      type: 'path',
      subpaths: regionToSubpaths(layer.region),
      style: { fill: layer.color, stroke: '#2b2f36', strokeWidth: 0.12, fillRule: 'nonzero', opacity: 1, extra: {} }
    })
  })
  const thin = showThin ? unite(...made.layers.map((l) => l.thin)) : []
  if (thin.length > 0) {
    children.push({ type: 'path', subpaths: regionToSubpaths(thin), style: { fill: LAYER_THIN_COLOR, stroke: LAYER_THIN_COLOR, strokeWidth: 0.2, fillRule: 'nonzero', opacity: 0.75, extra: {} } })
  }
  return { type: 'group', children }
}
