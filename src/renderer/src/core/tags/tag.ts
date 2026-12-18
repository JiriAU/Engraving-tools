/**
 * One tag, sign or patch: its outline, border, mounting holes, lines of text,
 * and an optional QR code and logo. The design is worked out once, and each
 * tag of a batch then gets its own text and code from the list.
 */

import { type Pt, type Subpath, mapSubpath } from '../bezier/cubic'
import { type ErrorLevel, encodeQr } from '../qr/encode'
import { type QrEngrave, engravedCells, mergeCells, squareSize } from '../qr/outline'
import { placeArtwork } from '../shape/cutOutline'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, circle, grow, regionArea, regionBounds, regionOf, subtract } from '../shape/region'
import { transformGroup } from '../svg/document'
import { ellipsePath, rectPath } from '../svg/shapes'
import { translate } from '../svg/transform'
import type { FlatDoc, FlatGroup, Rect } from '../svg/types'
import type { TextFont } from '../text/font'
import { arcLine, setLine, weld } from '../text/line'
import { type Numbering, type TagRow, fillText, tagNumber } from './list'
import { type TagShape, nearestInside, spanAcross, spanDown, spans, tagOutline } from './shapes'

export type HoleLayout = 'none' | 'top' | 'top2' | 'sides' | 'corners'
export type BorderKind = 'none' | 'line' | 'band'
/** Where a code or a logo sits; the text takes the room that is left. In the middle the text does not make way. */
export type Place = 'left' | 'right' | 'top' | 'bottom' | 'centre'
export type LinePath = 'straight' | 'arcTop' | 'arcBottom'

export interface TagLine {
  /** the text, which may hold {name}, {second} and {number} */
  text: string
  /** height of the capital letters */
  height: number
  path: LinePath
}

export interface TagExtra {
  on: boolean
  /** width; a code is as high as it is wide, a logo keeps its proportions */
  size: number
  place: Place
  dx: number
  dy: number
}

export interface TagDesign {
  shape: TagShape
  border: BorderKind
  /** from the edge of the tag to the border */
  borderInset: number
  /** width of an engraved band */
  borderWidth: number
  holes: HoleLayout
  holeDiameter: number
  /** material left between a hole and the edge */
  holeEdge: number
  /** room kept clear around text, codes and logos: from the edge or the border, and around the holes */
  margin: number
  lines: TagLine[]
  /** room between two straight lines of text */
  lineGap: number
  textDx: number
  textDy: number
  qr: TagExtra & {
    /** what the code holds, which may use {name}, {second} and {number} */
    content: string
    engrave: QrEngrave
  }
  logo: TagExtra
  numbering: Numbering
  /** cut the tags out of a sheet; off for ready-made blanks, whose edge is then only shown as a guide */
  cut: boolean
}

export const TAG_DEFAULTS: TagDesign = {
  shape: { kind: 'rounded', width: 70, height: 30, radius: 4 },
  border: 'none',
  borderInset: 2,
  borderWidth: 0.8,
  holes: 'none',
  holeDiameter: 4,
  holeEdge: 2.5,
  margin: 2.5,
  lines: [
    { text: '{name}', height: 7, path: 'straight' },
    { text: '{second}', height: 3.5, path: 'straight' },
    { text: '', height: 3.5, path: 'straight' }
  ],
  lineGap: 2.5,
  textDx: 0,
  textDy: 0,
  qr: { on: false, size: 18, place: 'left', dx: 0, dy: 0, content: '{number}', engrave: 'squares' },
  logo: { on: false, size: 15, place: 'left', dx: 0, dy: 0 },
  numbering: { start: 1, digits: 3 },
  cut: true
}

/** QR codes on tags use medium error correction: a tag is flat and clean, and a smaller code has bigger squares. */
export const TAG_QR_LEVEL: ErrorLevel = 'M'
/** Squares smaller than this may not engrave cleanly. The same starting figure as the QR tool. */
export const SMALLEST_SQUARE = 0.5

export interface Hole {
  x: number
  y: number
  r: number
}

export interface TagFrame {
  width: number
  height: number
  /** the edge of the tag */
  outline: Subpath[]
  holes: Hole[]
  /** a border to score as a line */
  borderLine: Subpath[]
  /** a border to engrave as a band */
  borderBand: Subpath[]
  /** where text may go */
  free: Region
  /** free, before the code and logo took their room: what the text of a tag is checked against */
  clear: Region
  /** the room for straight lines of text; they are centred in it */
  textBox: Rect
  qrBox: Rect | null
  logo: { group: FlatGroup; box: Rect } | null
  /** the circle that text on an arc follows, and the radius its letters may reach out to */
  arc: { cx: number; cy: number; top: number; bottom: number }
  warnings: string[]
}

function rectRegion(r: Rect): Region {
  return regionOf(rectPath(r.x, r.y, r.width, r.height))
}

/** How far the safe area is from the edge of the tag. */
function safeInset(d: TagDesign): number {
  if (d.border === 'none') return d.margin
  return d.borderInset + (d.border === 'band' ? d.borderWidth : 0) + d.margin
}

function placeHoles(d: TagDesign, outline: Region, width: number, height: number, warnings: string[]): Hole[] {
  if (d.holes === 'none') return []
  const r = d.holeDiameter / 2
  if (!(r > 0)) return []
  const centres = grow(outline, -(d.holeEdge + r))
  if (centres.length === 0) {
    warnings.push('The holes do not fit on this tag. Make them smaller or put them closer to the edge.')
    return []
  }
  const near = (x: number, y: number): Pt | null => nearestInside(centres, { x, y })
  let at: (Pt | null)[]
  if (d.holes === 'top') {
    const down = spans(centres, width / 2, true)[0]
    at = [down ? { x: width / 2, y: down.from } : near(width / 2, 0)]
  } else if (d.holes === 'sides') {
    const across = spans(centres, height / 2, false)
    at = across.length > 0 ? [{ x: across[0].from, y: height / 2 }, { x: across[across.length - 1].to, y: height / 2 }] : [near(0, height / 2), near(width, height / 2)]
  } else if (d.holes === 'top2') {
    at = [near(0, 0), near(width, 0)]
  } else {
    at = [near(0, 0), near(width, 0), near(width, height), near(0, height)]
  }
  const holes = at.filter((p): p is Pt => p !== null).map((p) => ({ x: p.x, y: p.y, r }))
  const crowded = holes.some((a, i) => holes.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < 2 * r + 1))
  if (crowded) warnings.push('The holes run into each other. Make the tag larger or the holes smaller.')
  if (d.holeEdge < 1.5) warnings.push('Less than 1.5 mm of material around a hole tears out easily.')
  return holes
}

/** Everything about a design that is the same on every tag. Throws a readable message when the shape cannot be made. */
export function tagFrame(d: TagDesign, assets: { outline: Subpath[] | null; logo: FlatDoc | null }): TagFrame {
  const o = tagOutline(d.shape, assets.outline)
  const { width, height } = o
  const warnings: string[] = []

  let borderLine: Subpath[] = []
  let borderBand: Subpath[] = []
  if (d.border !== 'none') {
    const outer = grow(o.region, -Math.max(0, d.borderInset))
    if (d.border === 'line') borderLine = regionToCurves(outer)
    else if (d.borderWidth > 0) borderBand = regionToCurves(subtract(outer, grow(outer, -d.borderWidth)))
  }

  const holes = placeHoles(d, o.region, width, height, warnings)
  const safe = grow(o.region, -safeInset(d))
  if (safe.length === 0) throw new Error('The border and margins leave no room on the tag. Make them smaller.')
  const keepOut = holes.map((h) => circle(h.x, h.y, h.r + d.margin))
  const clear = keepOut.length > 0 ? subtract(safe, keepOut) : safe
  if (clear.length === 0) throw new Error('The holes leave no room on the tag. Make them smaller.')

  const cx = width / 2
  const cy = height / 2
  // the room through the middle of the tag, between its edges and past any hole on the way
  const bounds = regionBounds(clear) as Rect
  const across = spanAcross(clear, cy, cx) ?? { from: bounds.x, to: bounds.x + bounds.width }
  const down = spanDown(clear, cx, cy) ?? { from: bounds.y, to: bounds.y + bounds.height }
  const box = { left: across.from, right: across.to, top: down.from, bottom: down.to }

  // A code or logo at a side sits as far out as the shape lets it, and the text gets what is left.
  const taken: Rect[] = []
  const seat = (e: TagExtra, w: number, h: number, what: string): Rect | null => {
    if (!(w > 0) || !(h > 0)) return null
    const mx = (box.left + box.right) / 2
    const my = (box.top + box.bottom) / 2
    let rect: Rect
    if (e.place === 'centre') {
      rect = { x: cx - w / 2 + e.dx, y: cy - h / 2 + e.dy, width: w, height: h }
    } else if (e.place === 'left' || e.place === 'right') {
      const rows = [my - h / 2, my, my + h / 2].map((y) => spanAcross(clear, y + e.dy, mx)).filter((s) => s !== null)
      if (e.place === 'left') {
        const x = Math.max(box.left, ...rows.map((s) => s.from))
        rect = { x: x + e.dx, y: my - h / 2 + e.dy, width: w, height: h }
        box.left = rect.x + w + d.margin
      } else {
        const x = Math.min(box.right, ...rows.map((s) => s.to))
        rect = { x: x - w + e.dx, y: my - h / 2 + e.dy, width: w, height: h }
        box.right = rect.x - d.margin
      }
    } else {
      const cols = [mx - w / 2, mx, mx + w / 2].map((x) => spanDown(clear, x + e.dx, my)).filter((s) => s !== null)
      if (e.place === 'top') {
        const y = Math.max(box.top, ...cols.map((s) => s.from))
        rect = { x: mx - w / 2 + e.dx, y: y + e.dy, width: w, height: h }
        box.top = rect.y + h + d.margin
      } else {
        const y = Math.min(box.bottom, ...cols.map((s) => s.to))
        rect = { x: mx - w / 2 + e.dx, y: y - h + e.dy, width: w, height: h }
        box.bottom = rect.y - d.margin
      }
    }
    const outside = regionArea(subtract(rectRegion(rect), clear))
    if (outside > 0.005 * w * h) warnings.push(`${what} reaches past the margin or into a hole. Make it smaller or move it.`)
    if (e.place !== 'centre') taken.push({ x: rect.x - d.margin, y: rect.y - d.margin, width: w + 2 * d.margin, height: h + 2 * d.margin })
    return rect
  }

  let logo: TagFrame['logo'] = null
  if (d.logo.on && assets.logo) {
    const placed = placeArtwork(assets.logo, d.logo.size)
    const rect = placed ? seat(d.logo, placed.width, placed.height, 'The logo') : null
    if (placed && rect) logo = { group: transformGroup(placed.group, translate(rect.x, rect.y)), box: rect }
  }
  const qrBox = d.qr.on ? seat(d.qr, d.qr.size, d.qr.size, 'The QR code') : null
  if (box.right - box.left <= 0 || box.bottom - box.top <= 0) warnings.push('The code and the logo leave no room for text.')

  const free = taken.length > 0 ? subtract(clear, taken.map((r) => rectRegion(r)).flat()) : clear

  // Text on an arc follows a circle round the middle of the tag, and stays below a hole at the top.
  const reach = Math.min(width, height) / 2 - safeInset(d)
  const topHole = d.holes === 'top' && holes[0] ? cy - (holes[0].y + holes[0].r + d.margin) : reach
  return {
    width,
    height,
    outline: o.curves,
    holes,
    borderLine,
    borderBand,
    free,
    clear,
    textBox: { x: box.left, y: box.top, width: Math.max(0, box.right - box.left), height: Math.max(0, box.bottom - box.top) },
    qrBox,
    logo,
    arc: { cx, cy, top: Math.min(reach, topHole), bottom: reach },
    warnings
  }
}

export interface TagFit {
  /** the smallest any line of this tag was shrunk to; 1 when nothing was shrunk */
  scale: number
  /** height of the smallest capitals on this tag as engraved; 0 when it has no text */
  smallest: number
  /** a line has no room at all where it sits */
  noRoom: boolean
  /** characters the font has no shape for */
  missing: string[]
  /** why this tag's code could not be made, or null */
  qrError: string | null
  /** side of one square of this tag's code, in millimetres; 0 without a code */
  square: number
}

export interface TagArt extends TagFit {
  /** lettering, welded into clean outlines */
  text: Subpath[]
  /** the code's squares, or its background */
  qr: Subpath[]
  /** the tag's number, for file comments and the preview */
  number: string
  warnings: string[]
}

interface Laid {
  /** unwelded lettering, line by line */
  lines: Subpath[][]
  fit: TagFit
  qr: Subpath[]
  number: string
}

/** The widest arcs of text may run: half the circle each when there are two, most of it for one. */
const ARC_BOTH = (160 * Math.PI) / 180
const ARC_ALONE = (300 * Math.PI) / 180

function lay(frame: TagFrame, d: TagDesign, font: TextFont | null, row: TagRow, index: number, draw: boolean): Laid {
  const number = tagNumber(row, index, d.numbering)
  const fit: TagFit = { scale: 1, smallest: 0, noRoom: false, missing: [], qrError: null, square: 0 }
  const out: Subpath[][] = []
  const texts = d.lines.map((l) => ({ ...l, text: fillText(l.text, row, number) })).filter((l) => l.text !== '' && l.height > 0)
  const note = (scale: number, height: number): void => {
    fit.scale = Math.min(fit.scale, scale)
    fit.smallest = fit.smallest === 0 ? height * scale : Math.min(fit.smallest, height * scale)
  }

  if (font && texts.length > 0) {
    fit.missing = font.missing(texts.map((l) => l.text).join(''))
    const straight = texts.filter((l) => l.path === 'straight')
    const blockH = straight.reduce((h, l) => h + l.height, 0) + d.lineGap * Math.max(0, straight.length - 1)
    const cx = frame.textBox.x + frame.textBox.width / 2 + d.textDx
    let top = frame.textBox.y + frame.textBox.height / 2 + d.textDy - blockH / 2
    for (const l of straight) {
      const set = setLine(font, l.text, l.height)
      const ink = set.maxX - set.minX
      // the narrowest the free area is anywhere across the height of the letters, kept even on both sides
      let room = Infinity
      for (const y of [top, top + l.height / 2, top + l.height]) {
        const s = spanAcross(frame.free, y, cx)
        room = Math.min(room, s ? 2 * Math.min(cx - s.from, s.to - cx) : 0)
      }
      if (room <= 0) fit.noRoom = true
      const scale = ink > 0 && room > 0 ? Math.min(1, room / ink) : 1
      note(scale, l.height)
      if (draw) {
        const mid = (set.minX + set.maxX) / 2
        // a shrunk line stays in the middle of the height it was given
        const base = top + l.height / 2 + (l.height / 2) * scale
        out.push(set.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: cx + (p.x - mid) * scale, y: base + p.y * scale }))))
      }
      top += l.height + d.lineGap
    }
    const arcs = texts.filter((l) => l.path !== 'straight')
    const widest = arcs.some((l) => l.path === 'arcTop') && arcs.some((l) => l.path === 'arcBottom') ? ARC_BOTH : ARC_ALONE
    // several lines on the same side step inward one after another
    let topReach = frame.arc.top
    let bottomReach = frame.arc.bottom
    for (const l of arcs) {
      const side = l.path === 'arcTop' ? 'top' : 'bottom'
      // capitals along the top reach out to the circle; along the bottom they stand on it
      const radius = side === 'top' ? topReach - l.height : bottomReach
      if (side === 'top') topReach -= l.height + d.lineGap
      else bottomReach -= l.height + d.lineGap
      if (!(radius > l.height * 0.5)) {
        fit.noRoom = true
        continue
      }
      const arc = arcLine(font, l.text, l.height, radius, side, widest)
      note(arc.scale, l.height)
      // a shrunk line keeps its outer edge on the same circle
      const r = side === 'top' ? radius + l.height * (1 - arc.scale) : radius
      const placed = arc.scale < 1 ? arcLine(font, l.text, l.height * arc.scale, r, side, Infinity) : arc
      if (draw) out.push(placed.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + frame.arc.cx, y: p.y + frame.arc.cy }))))
    }
  }

  let qr: Subpath[] = []
  if (frame.qrBox) {
    const content = fillText(d.qr.content, row, number)
    if (content === '') fit.qrError = 'The code has nothing in it.'
    else {
      try {
        const code = encodeQr(content, TAG_QR_LEVEL)
        const side = squareSize(code, frame.qrBox.width)
        fit.square = side
        if (draw) {
          const { x, y } = frame.qrBox
          qr = mergeCells(engravedCells(code, d.qr.engrave)).map((sp) => mapSubpath(sp, (p) => ({ x: x + p.x * side, y: y + p.y * side })))
        }
      } catch (e) {
        fit.qrError = e instanceof Error ? e.message : String(e)
      }
    }
  }
  return { lines: out, fit, qr, number }
}

/** How one tag's text and code fit, without drawing them. Quick enough to run over a whole list. */
export function fitTag(frame: TagFrame, d: TagDesign, font: TextFont | null, row: TagRow, index: number): TagFit {
  return lay(frame, d, font, row, index, false).fit
}

/**
 * One tag's own text and code, in the tag's millimetres. With `check`, the
 * lettering is also tested against the margins and holes, which takes longer
 * and is meant for the tag on show.
 */
export function drawTag(frame: TagFrame, d: TagDesign, font: TextFont | null, row: TagRow, index: number, check = false): TagArt {
  const laid = lay(frame, d, font, row, index, true)
  const text = laid.lines.flatMap((l) => weld(l))
  const warnings: string[] = []
  if (check && text.length > 0) {
    // half the margin is let through: a descender dipping into it is not worth a warning
    const allowed = grow(frame.clear, d.margin / 2)
    if (regionArea(subtract(regionOf(text), allowed)) > 0.05) warnings.push('Some of the text on this tag reaches into the margin or a hole.')
  }
  return { ...laid.fit, text, qr: laid.qr, number: laid.number, warnings }
}

export interface BatchSummary {
  count: number
  /** tags with a line shrunk to fit */
  shrunk: number
  /** height of the smallest capitals on any tag; 0 when no tag has text */
  smallestLetters: number
  /** tags with a line that has no room where it sits, by their place in the list from 1 */
  noRoom: number[]
  /** characters missing from the font, with the first tag that needs each */
  missing: { char: string; tag: number }[]
  /** tags whose code could not be made, with the reason of the first */
  qrFailed: number[]
  qrReason: string | null
  /** the smallest square of any code; 0 without codes */
  smallestSquare: number
  /** the tag whose text was shrunk the most, from 0; the first tag when none was */
  tightest: number
}

/** What to tell the user about the whole batch before it is saved. */
export function summarizeTags(frame: TagFrame, d: TagDesign, font: TextFont | null, rows: TagRow[]): BatchSummary {
  const out: BatchSummary = { count: rows.length, shrunk: 0, smallestLetters: 0, noRoom: [], missing: [], qrFailed: [], qrReason: null, smallestSquare: 0, tightest: 0 }
  let tightest = 1
  rows.forEach((row, i) => {
    const fit = fitTag(frame, d, font, row, i)
    if (fit.scale < 1) out.shrunk++
    if (fit.scale < tightest) {
      tightest = fit.scale
      out.tightest = i
    }
    if (fit.smallest > 0) out.smallestLetters = out.smallestLetters === 0 ? fit.smallest : Math.min(out.smallestLetters, fit.smallest)
    if (fit.noRoom) out.noRoom.push(i + 1)
    for (const char of fit.missing) if (!out.missing.some((m) => m.char === char)) out.missing.push({ char, tag: i + 1 })
    if (fit.qrError) {
      out.qrFailed.push(i + 1)
      out.qrReason ??= fit.qrError
    }
    if (fit.square > 0) out.smallestSquare = out.smallestSquare === 0 ? fit.square : Math.min(out.smallestSquare, fit.square)
  })
  return out
}

/** A hole as a circle to cut. */
export function holePath(h: Hole): Subpath[] {
  return ellipsePath(h.x, h.y, h.r, h.r)
}
