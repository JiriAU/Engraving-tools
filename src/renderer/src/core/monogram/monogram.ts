/**
 * Monograms from the letters of any font: initials shaped to fill a circle,
 * letters that interlock, and a large letter split in two with a name across
 * the middle. A ring, a ring of dots or a wreath can go around any of them.
 *
 * Everything is in millimetres with y downward, centred on 0,0, as filled
 * outlines.
 */

import { type Box, type Pt, type Subpath, cubicsOf, emptyBox, evalCubic, extendBox, mapSubpath } from '../bezier/cubic'
import { type WarpSource, warpSubpaths } from '../bezier/warpFit'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, circle, grow, overlap, piecesOf, regionBounds, regionOf, strokeRegion, subtract, unite, withoutHoles } from '../shape/region'
import { engraveStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'
import type { TextFont } from '../text/font'
import { setLine } from '../text/line'

export type MonogramStyle = 'circle' | 'interlock' | 'split'

export interface Monogram {
  /** filled outlines, centred on 0,0 */
  subpaths: Subpath[]
  bounds: Rect
  /** the smallest circle about 0,0 that holds the monogram */
  radius: number
  warnings: string[]
}

/** The letters of what was typed, without the spaces between them. */
export function lettersOf(text: string): string[] {
  return Array.from(text.replace(/\s+/gu, ''))
}

interface Letter {
  /** in ems, the baseline at y = 0 */
  subpaths: Subpath[]
  box: Box
}

function letter(font: TextFont, ch: string): Letter {
  const subpaths = font.missing(ch).length > 0 ? [] : font.run(ch).subpaths
  const box = extendBox(emptyBox(), subpaths)
  if (subpaths.length === 0 || !(box.maxX > box.minX) || !(box.maxY > box.minY)) throw new Error(`The font has no shape for "${ch}". Pick another font or another letter.`)
  return { subpaths, box }
}

/** How far outlines reach from 0,0: the corners of the box around them are often empty. */
function reachOf(subpaths: Subpath[]): number {
  let far = 0
  for (const sp of subpaths) {
    for (const c of cubicsOf(sp)) {
      for (let i = 0; i <= 8; i++) {
        const p = evalCubic(c, i / 8)
        far = Math.max(far, Math.hypot(p.x, p.y))
      }
    }
  }
  return far
}

function finish(subpaths: Subpath[], warnings: string[], radius?: number): Monogram {
  const box = extendBox(emptyBox(), subpaths)
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2
  // a circle monogram is centred on its circle already
  const centred = radius === undefined ? subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x - cx, y: p.y - cy }))) : subpaths
  const w = box.maxX - box.minX
  const h = box.maxY - box.minY
  return {
    subpaths: centred,
    bounds: radius === undefined ? { x: -w / 2, y: -h / 2, width: w, height: h } : { x: -radius, y: -radius, width: 2 * radius, height: 2 * radius },
    radius: radius ?? reachOf(centred),
    warnings
  }
}

// ---------------------------------------------------------------- circle ---

export interface CircleOptions {
  diameter: number
  /** room between the letters */
  gap: number
  /** how much wider than the others the middle letter of three is: 1 is the same */
  centre: number
}

/** How near to the rim the outer letters start, as a share of the radius. A letter that started on the rim would start with no height. */
const REACH = 0.95
const REACH_ALONE = 0.72
export const MOST_CIRCLE_LETTERS = 4

/**
 * Stretches a letter to fill the part of a circle between two upright lines:
 * left to right evenly, and up and down so that its top and bottom lie on the
 * circle everywhere.
 */
function fillColumn(l: Letter, radius: number, x0: number, x1: number): Subpath[] {
  const sx = (x1 - x0) / (l.box.maxX - l.box.minX)
  const high = l.box.maxY - l.box.minY
  const map: WarpSource = {
    breaksY: [],
    bandOf: () => 0,
    eval(x, y) {
      const u = x0 + (x - l.box.minX) * sx
      const half = Math.sqrt(Math.max(radius * radius - u * u, 1e-9))
      const k = (2 * (y - l.box.minY)) / high - 1
      return { u, v: half * k, ux: sx, uy: 0, vx: (-u / half) * sx * k, vy: (2 * half) / high }
    }
  }
  return warpSubpaths(map, l.subpaths, { tolerance: 0.01, maxDepth: 10 })
}

/** Throws, in words for the user, when the letters cannot fill a circle. */
export function circleMonogram(font: TextFont, text: string, o: CircleOptions): Monogram {
  const chars = lettersOf(text)
  if (chars.length === 0) throw new Error('Type the letters of the monogram.')
  if (chars.length > MOST_CIRCLE_LETTERS) throw new Error(`A circle monogram holds up to ${MOST_CIRCLE_LETTERS} letters.`)
  if (!(o.diameter > 0)) throw new Error('The monogram needs a size.')
  const radius = o.diameter / 2
  const n = chars.length
  const reach = (n === 1 ? REACH_ALONE : REACH) * radius
  const gap = Math.max(0, o.gap)
  const room = 2 * reach - (n - 1) * gap
  if (room < n * 0.05 * radius) throw new Error('The room between the letters leaves none for the letters.')
  const weights = chars.map((_, i) => (n === 3 && i === 1 ? Math.max(0.5, Math.min(3, o.centre)) : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  const subpaths: Subpath[] = []
  let x = -reach
  chars.forEach((ch, i) => {
    const width = (room * weights[i]) / total
    subpaths.push(...fillColumn(letter(font, ch), radius, x, x + width))
    x += width + gap
  })
  return finish(subpaths, [], radius)
}

// ------------------------------------------------------------- interlock ---

export interface InterlockOptions {
  /** height of a capital letter */
  height: number
  /** how much of a letter the next one covers, 0 to 0.9 of the narrower of the two */
  overlap: number
  /** how much lower each letter stands than the one before it, as a share of the height; below 0 is higher */
  stagger: number
  /** how much larger than the others the middle letter of three is: 1 is the same */
  centre: number
  /** where letters cross: one over and one under in turn, each in front of the one before, or all joined into one shape */
  crossing: 'woven' | 'stacked' | 'joined'
  /** the clear line left beside a letter that passes over another */
  gap: number
}

export const MOST_INTERLOCK_LETTERS = 4

function middleOf(region: Region): Pt {
  const b = regionBounds(region)
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : { x: 0, y: 0 }
}

/** Throws, in words for the user, when the letters cannot be set. */
export function interlockMonogram(font: TextFont, text: string, o: InterlockOptions): Monogram {
  const chars = lettersOf(text)
  if (chars.length === 0) throw new Error('Type the letters of the monogram.')
  if (chars.length > MOST_INTERLOCK_LETTERS) throw new Error(`Interlocking letters work for up to ${MOST_INTERLOCK_LETTERS} letters.`)
  if (!(o.height > 0)) throw new Error('The monogram needs a size.')
  const n = chars.length
  const cover = Math.max(0, Math.min(0.9, o.overlap))
  const regions: Region[] = []
  let right = 0
  let before = 0
  chars.forEach((ch, i) => {
    const l = letter(font, ch)
    const scale = ((n === 3 && i === 1 ? Math.max(0.5, Math.min(3, o.centre)) : 1) * o.height) / font.capHeight
    const width = (l.box.maxX - l.box.minX) * scale
    const left = i === 0 ? 0 : right - cover * Math.min(before, width)
    // the middle of the capital's height goes on the line the letters step down along
    const dx = left - l.box.minX * scale
    const dy = (i - (n - 1) / 2) * o.stagger * o.height + (font.capHeight * scale) / 2
    regions.push(regionOf(l.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x * scale + dx, y: p.y * scale + dy })))))
    right = left + width
    before = width
  })

  const warnings: string[] = []
  const gap = Math.max(0, o.gap)
  const cuts: Region[] = regions.map(() => [])
  let crossings = 0
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const shared = overlap(regions[i], regions[j])
      if (shared.length === 0) continue
      const parts = piecesOf(shared)
      crossings += parts.length
      if (o.crossing === 'joined' || gap === 0) continue
      if (o.crossing === 'stacked') {
        // the later letter lies in front of the earlier one
        cuts[i] = unite(cuts[i], grow(regions[j], gap))
        continue
      }
      // from the top down, the two letters take turns to pass over
      parts
        .map((part) => ({ part, at: middleOf(part) }))
        .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)
        .forEach(({ part }, k) => {
          const over = k % 2 === 0 ? j : i
          const under = over === j ? i : j
          cuts[under] = unite(cuts[under], overlap(grow(regions[over], gap), grow(part, 2 * gap)))
        })
    }
  }
  if (n > 1 && crossings === 0) warnings.push('The letters do not cross anywhere. Let them cover more of each other.')
  const done = regions.map((r, i) => (cuts[i].length > 0 ? subtract(r, cuts[i]) : r))
  return finish(regionToCurves(unite(...done)), warnings)
}

// ----------------------------------------------------------------- split ---

export interface SplitOptions {
  /** height of the large letter, as a capital */
  height: number
  /** height of a capital of the name */
  nameHeight: number
  /** clear room above and below the name */
  gap: number
  /** a line above and below the name */
  rules: boolean
  /** thickness of those lines */
  rule: number
  /** the name higher (below 0) or lower than the middle of the letter, as a share of its height */
  shift: number
}

/** Throws, in words for the user, when letter and name cannot be set. */
export function splitMonogram(font: TextFont, nameFont: TextFont, text: string, name: string, o: SplitOptions): Monogram {
  const ch = lettersOf(text)[0]
  if (!ch) throw new Error('Type the letter that is split.')
  const words = name.trim()
  if (words === '') throw new Error('Type the name that goes across the middle.')
  if (!(o.height > 0) || !(o.nameHeight > 0)) throw new Error('The letter and the name need a size.')
  const l = letter(font, ch)
  const scale = o.height / font.capHeight
  const big = regionOf(l.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x * scale, y: p.y * scale }))))
  const cx = ((l.box.minX + l.box.maxX) / 2) * scale
  const width = (l.box.maxX - l.box.minX) * scale
  const cy = -o.height / 2 + Math.max(-0.4, Math.min(0.4, o.shift)) * o.height

  const line = setLine(nameFont, words, o.nameHeight)
  const missing = nameFont.missing(words)
  if (line.subpaths.length === 0) throw new Error('The font of the name has no shapes for it. Pick another font.')
  const ink = extendBox(emptyBox(), line.subpaths)
  const dx = cx - (ink.minX + ink.maxX) / 2
  const dy = cy - (ink.minY + ink.maxY) / 2
  const written = regionOf(line.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + dx, y: p.y + dy }))))

  const gap = Math.max(0, o.gap)
  const rule = o.rules ? Math.max(0, o.rule) : 0
  const inner = (ink.maxY - ink.minY) / 2 + gap
  // beyond a line there is a little clear room before the letter goes on
  const half = rule > 0 ? inner + rule + gap * 0.6 : inner
  const wide = Math.max(width, ink.maxX - ink.minX) + 1.2 * o.nameHeight
  const band: Region = [box(cx - Math.max(width, wide) / 2 - 1, cy - half, Math.max(width, wide) + 2, 2 * half)]
  const parts: Region[] = [subtract(big, band), written]
  if (rule > 0) parts.push([box(cx - wide / 2, cy - inner - rule, wide, rule)], [box(cx - wide / 2, cy + inner, wide, rule)])

  const warnings: string[] = []
  if (missing.length > 0) warnings.push(`The font of the name has no shape for ${missing.map((m) => `"${m}"`).join(', ')}.`)
  if (2 * half > 0.6 * o.height) warnings.push('The name takes up more than half the height of the letter, which leaves little of it. Make the name smaller or the letter larger.')
  return finish(regionToCurves(unite(...parts)), warnings)
}

function box(x: number, y: number, w: number, h: number): Pt[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ]
}

// ---------------------------------------------------------------- frames ---

export type FrameKind = 'ring' | 'double' | 'dots' | 'wreath'

export interface FrameOptions {
  kind: FrameKind
  /** room between the monogram and the frame */
  gap: number
  /** thickness of the frame's line, and the measure of its dots and leaves */
  weight: number
}

export interface Frame {
  subpaths: Subpath[]
  /** how far the frame reaches from the middle */
  radius: number
}

function ring(inner: number, thickness: number): Region {
  return subtract([circle(0, 0, inner + thickness)], [circle(0, 0, inner)])
}

/** A leaf from its foot toward its tip: two curves, fuller near the foot. */
function leaf(foot: Pt, dir: Pt, length: number, width: number): Subpath {
  const side = { x: -dir.y, y: dir.x }
  const at = (along: number, across: number): Pt => ({ x: foot.x + dir.x * along * length + side.x * across * width, y: foot.y + dir.y * along * length + side.y * across * width })
  return {
    start: at(0, 0),
    segs: [
      { c1: at(0.25, 0.75), c2: at(0.7, 0.45), p: at(1, 0) },
      { c1: at(0.7, -0.45), c2: at(0.25, -0.75), p: at(0, 0) }
    ],
    closed: true
  }
}

/** Notches narrower than twice this are closed in a wreath. */
const CLOSE = 0.08

/** Two branches of leaves that rise from the bottom on either side and leave the top open. */
function wreath(inner: number, weight: number): { region: Region; radius: number } {
  const length = Math.max(4 * weight, inner * 0.24)
  const width = length * 0.42
  const stem = inner + 0.62 * length
  const from = (10 * Math.PI) / 180
  const to = (152 * Math.PI) / 180
  const step = (0.62 * length) / stem
  const tilt = (34 * Math.PI) / 180
  const shapes: Region[] = []
  for (const mirror of [1, -1]) {
    // along the branch: 0 at the bottom of the circle, rising round the side
    const at = (a: number): Pt => ({ x: -mirror * stem * Math.sin(a), y: stem * Math.cos(a) })
    const along = (a: number): Pt => ({ x: -mirror * Math.cos(a), y: -Math.sin(a) })
    const out = (a: number): Pt => ({ x: -mirror * Math.sin(a), y: Math.cos(a) })
    const line: Pt[] = []
    for (let a = from; a <= to + 1e-9; a += (to - from) / 48) line.push(at(a))
    shapes.push(strokeRegion(line, false, weight * 0.6, true))
    for (let a = from + step / 2; a < to - step / 4; a += step) {
      // leaves grow smaller toward the tip of the branch
      const size = 1 - 0.45 * ((a - from) / (to - from)) ** 2
      for (const way of [1, -1]) {
        const t = along(a)
        const o = out(a)
        const dir = { x: t.x * Math.cos(tilt) + way * o.x * Math.sin(tilt), y: t.y * Math.cos(tilt) + way * o.y * Math.sin(tilt) }
        shapes.push(regionOf([leaf(at(a), dir, length * size, width * size)]))
      }
    }
    // the last leaf grows out of the end of the stem
    const end = to - step / 5
    shapes.push(regionOf([leaf(at(end), along(end), length * 0.65, width * 0.6)]))
  }
  // The specks of ground that leaves enclose where they overlap are filled in, and the
  // hairline notches between a leaf and the stem are closed: neither would engrave cleanly.
  return { region: withoutHoles(grow(grow(unite(...shapes), CLOSE), -CLOSE)), radius: stem + 0.62 * length }
}

/** A frame around a monogram that reaches `radius` from the middle. */
export function monogramFrame(radius: number, o: FrameOptions): Frame {
  if (!(o.weight > 0)) throw new Error('The frame needs a thickness.')
  const inner = radius + Math.max(0, o.gap)
  const w = o.weight
  if (o.kind === 'ring') return { subpaths: regionToCurves(ring(inner, w)), radius: inner + w }
  if (o.kind === 'double') {
    const thin = w / 3
    const second = inner + w + 0.8 * w
    return { subpaths: regionToCurves(unite(ring(inner, w), ring(second, thin))), radius: second + thin }
  }
  if (o.kind === 'dots') {
    const d = 1.6 * w
    const r = inner + d / 2
    const count = Math.max(8, Math.round((2 * Math.PI * r) / (2.2 * d)))
    const dots: Region[] = []
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI
      dots.push([circle(r * Math.sin(a), -r * Math.cos(a), d / 2)])
    }
    return { subpaths: regionToCurves(unite(...dots)), radius: inner + d }
  }
  const made = wreath(inner, w)
  return { subpaths: regionToCurves(made.region), radius: made.radius }
}

// ------------------------------------------------------------------ file ---

/** Room left around the artwork on the saved page. */
export const PAGE_MARGIN = 2

/**
 * The artwork to save: the monogram and its frame as filled shapes to
 * engrave, and a frame of the user's own as it was drawn. `page` is the area
 * of the file.
 */
export function monogramFile(monogram: Monogram, frame: Frame | null, own: { group: FlatGroup; radius: number } | null = null): { group: FlatGroup; page: Rect } {
  const children: FlatNode[] = []
  if (own) children.push({ type: 'group', id: 'frame', label: 'Frame', children: [own.group] })
  const subpaths = frame ? [...monogram.subpaths, ...frame.subpaths] : monogram.subpaths
  children.push({ type: 'group', id: 'engrave', label: 'Engrave', children: [{ type: 'path', subpaths, style: engraveStyle() }] })
  const reach = Math.max(frame?.radius ?? 0, own?.radius ?? 0)
  const b = monogram.bounds
  const halfW = Math.max(reach, -b.x, b.x + b.width) + PAGE_MARGIN
  const halfH = Math.max(reach, -b.y, b.y + b.height) + PAGE_MARGIN
  return { group: { type: 'group', children }, page: { x: -halfW, y: -halfH, width: 2 * halfW, height: 2 * halfH } }
}
