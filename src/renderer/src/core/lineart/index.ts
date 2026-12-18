/**
 * A photo drawn as vector marks, ready to preview, to save or to put on a tumbler.
 */

import type { Subpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, overlap, piecesOf, regionArea, ringArea } from '../shape/region'
import { engraveStyle } from '../svg/laser'
import { ellipsePath } from '../svg/shapes'
import type { Rect } from '../svg/types'
import { type Drawn, crosshatch, halftone, hatch, spiral } from './marks'
import { inkSampler } from './sample'
import { stipple } from './stipple'
import { type InkImage, type LineArt, type LineArtSettings, SAFELY } from './types'

export { coarser, inkSampler } from './sample'
export { ribbon, ribbons } from './marks'
export { stipple } from './stipple'
export { LINE_ART_DEFAULTS, LINE_ART_STYLES, LINE_ART_USES, MAX_MARKS, SAFELY } from './types'
export type { InkImage, LineArt, LineArtLook, LineArtSettings, LineArtStyle } from './types'

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function tidy(s: LineArtSettings): LineArtSettings {
  const number = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback)
  const thinnest = clamp(number(s.thinnest, 0.1), 0.02, 5)
  return {
    ...s,
    thinnest,
    spacing: clamp(number(s.spacing, 1), Math.max(0.2, 1.5 * thinnest), 100),
    angle: number(s.angle, 0),
    fullness: clamp(number(s.fullness, 0.9), 0.05, 1),
    layers: clamp(Math.round(number(s.layers, 3)), 2, 4),
    dot: clamp(number(s.dot, 0.4), thinnest * SAFELY, 20),
    seed: Math.round(number(s.seed, 1))
  }
}

/** A ring that runs the way the outer rings of a region do. */
function outward(ring: Ring): Ring {
  return ringArea(ring) >= 0 ? ring : [...ring].reverse()
}

/**
 * @param ink how much of each pixel of the photo is to be engraved
 * @param width the size the picture is engraved at, in millimetres
 */
export function makeLineArt(ink: InkImage, width: number, height: number, raw: LineArtSettings): LineArt {
  if (!(width > 0) || !(height > 0)) throw new Error('The picture needs a size.')
  const s = tidy(raw)
  const bounds: Rect = { x: 0, y: 0, width, height }
  const frame: Region = [
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height }
    ]
  ]

  let drawn: Drawn
  let capped = false
  if (s.style === 'stipple') {
    const made = stipple(ink, width, height, s.dot, Math.min(0.7, s.fullness), s.seed)
    drawn = { dots: made.dots, rings: [], marks: made.dots.length }
    capped = made.capped
  } else {
    // a mark stands for the photo around it, about one spacing across
    const sampler = inkSampler(ink, width, height, s.spacing)
    drawn = s.style === 'halftone' ? halftone(sampler, width, height, s) : s.style === 'hatch' ? hatch(sampler, width, height, s) : s.style === 'crosshatch' ? crosshatch(sampler, width, height, s) : spiral(sampler, width, height, s)
  }

  const subpaths: Subpath[] = []
  let area = 0
  for (const d of drawn.dots) {
    subpaths.push(...ellipsePath(d.x, d.y, d.r, d.r))
    area += Math.PI * d.r * d.r
  }
  let marks = drawn.marks
  if (drawn.rings.length > 0) {
    // joined where they cross, so nothing is engraved twice, and cut to the picture
    const region = overlap(drawn.rings.map(outward), frame)
    area += regionArea(region)
    // the curves follow the outlines closely enough that a line stays as thick as it was made
    subpaths.push(...regionToCurves(region, Math.min(0.02, s.thinnest * 0.04)))
    // the spiral is counted by the pieces its edge-cut turns fall into: one, when it is whole
    if (s.style === 'spiral') marks = piecesOf(region).length
  }
  let segments = 0
  for (const sp of subpaths) segments += sp.segs.length

  return {
    group: { type: 'group', children: subpaths.length > 0 ? [{ type: 'path', subpaths, style: engraveStyle() }] : [] },
    bounds,
    marks,
    segments,
    coverage: area / (width * height),
    capped
  }
}
