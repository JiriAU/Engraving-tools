/**
 * The parts of a crate laid out on sheets the size of the laser bed, to cut.
 *
 * Sheets are filled one at a time, each as full as it can be made: of the
 * parts still to place, every mix that could cover no more than the sheet is
 * tried, the largest first, until one fits. Whether a mix fits is found with
 * the maximal rectangles method, under a few rules for where a part goes and
 * in a few orders, each part turned a quarter where that fits better. When
 * the parts are small enough that many go on a sheet, there are too many
 * mixes to try, and the sheet is filled with as many as fit instead.
 *
 * Each part is drawn grown by half the kerf, so that it comes out at its
 * size, and shrunk by a quarter of the fit, so that every joint has the play
 * the fit asks for.
 */

import { regionToCurves } from '../shape/fitCurves'
import { type Region, grow, regionArea, regionBounds } from '../shape/region'
import { transformGroup } from '../svg/document'
import { cutStyle } from '../svg/laser'
import { translate } from '../svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'
import type { Crate } from './crate'

export interface SheetOptions {
  width: number
  height: number
  /** kept free along the edges of a sheet */
  margin: number
  /** left between two parts */
  gap: number
}

/** A part to cut, y downward, its box starting at 0,0. */
export interface Piece {
  name: string
  outline: Region
  width: number
  height: number
  /** the material it takes, in square millimetres */
  area: number
}

export interface Spot {
  piece: number
  /** the top left corner of its box on the sheet */
  x: number
  y: number
  /** turned a quarter */
  turned: boolean
}

interface Free {
  x: number
  y: number
  w: number
  h: number
}

const EPS = 1e-6

/** Every part of `count` crates, drawn for the kerf and the fit. The lid is one for the whole stack. */
export function cratePieces(crate: Crate, count: number, kerf: number, fit: number): Piece[] {
  const out: Piece[] = []
  for (const panel of crate.panels) {
    // y upward to y downward, grown for the cut, its box moved to 0,0
    const grown = grow(panel.face, kerf / 2 - fit / 4)
    const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
    const outline = grown.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y })))
    const piece = { name: panel.name, outline, width: b.width, height: b.height, area: regionArea(panel.face) }
    const copies = panel.perCrate ? panel.count * count : panel.count
    for (let i = 0; i < copies; i++) out.push(piece)
  }
  return out
}

/** Where a part goes in a free rectangle: the least room left along the shorter or the longer side, the least area left, or as low as it can. */
type Rule = 'short' | 'long' | 'area' | 'low'
const RULES: Rule[] = ['short', 'long', 'area', 'low']

/** How well a part of w by h fits a free rectangle under a rule, lower being better. Null when it does not fit. */
function score(f: Free, w: number, h: number, rule: Rule): [number, number] | null {
  if (w > f.w + EPS || h > f.h + EPS) return null
  const a = f.w - w
  const b = f.h - h
  if (rule === 'short') return [Math.min(a, b), Math.max(a, b)]
  if (rule === 'long') return [Math.max(a, b), Math.min(a, b)]
  if (rule === 'area') return [f.w * f.h - w * h, Math.min(a, b)]
  return [f.y + h, f.x]
}

function inside(a: Free, b: Free): boolean {
  return a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS
}

/** The free rectangles left when `r` is taken out of them. */
function take(free: Free[], r: Free): Free[] {
  const next: Free[] = []
  for (const f of free) {
    if (r.x >= f.x + f.w - EPS || r.x + r.w <= f.x + EPS || r.y >= f.y + f.h - EPS || r.y + r.h <= f.y + EPS) {
      next.push(f)
      continue
    }
    if (r.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h })
    if (r.x + r.w < f.x + f.w - EPS) next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h })
    if (r.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y })
    if (r.y + r.h < f.y + f.h - EPS) next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h })
  }
  // a free rectangle inside another adds nothing
  return next.filter((a, i) => !next.some((b, j) => j !== i && inside(a, b) && (!inside(b, a) || j < i)))
}

interface Size {
  i: number
  w: number
  h: number
}

/**
 * Parts placed on an empty sheet in their order under one rule. With `all`,
 * null unless every one fits; otherwise the parts that do not fit are left out.
 */
function fill(sizes: Size[], room: { w: number; h: number }, rule: Rule, all: boolean): Spot[] | null {
  let free: Free[] = [{ x: 0, y: 0, w: room.w, h: room.h }]
  const out: Spot[] = []
  for (const s of sizes) {
    let best: { f: Free; turned: boolean; s: [number, number] } | null = null
    for (const f of free) {
      for (const turned of [false, true]) {
        const sc = turned ? score(f, s.h, s.w, rule) : score(f, s.w, s.h, rule)
        if (sc && (!best || sc[0] < best.s[0] - EPS || (Math.abs(sc[0] - best.s[0]) <= EPS && sc[1] < best.s[1] - EPS))) best = { f, turned, s: sc }
      }
    }
    if (!best) {
      if (all) return null
      continue
    }
    const r = { x: best.f.x, y: best.f.y, w: best.turned ? s.h : s.w, h: best.turned ? s.w : s.h }
    free = take(free, r)
    out.push({ piece: s.i, x: r.x, y: r.y, turned: best.turned })
  }
  return out
}

/** Orders to place parts in: the longest first, the largest first, the widest across first. */
const ORDERS: ((a: Size, b: Size) => number)[] = [
  (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h || a.i - b.i,
  (a, b) => b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h) || a.i - b.i,
  (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || a.i - b.i
]

/** Every part on one sheet, if some order and rule finds room for them all. */
function fitAll(sizes: Size[], room: { w: number; h: number }): Spot[] | null {
  for (const order of ORDERS) {
    const sorted = [...sizes].sort(order)
    for (const rule of RULES) {
      const spots = fill(sorted, room, rule, true)
      if (spots) return spots
    }
  }
  return null
}

/** As many of the parts as fit on one sheet, by the order and rule that cover most of it. */
function fitMost(sizes: Size[], room: { w: number; h: number }): Spot[] {
  let best: Spot[] = []
  let bestArea = -1
  const areaOf = new Map(sizes.map((s) => [s.i, s.w * s.h]))
  for (const order of ORDERS) {
    const sorted = [...sizes].sort(order)
    for (const rule of RULES) {
      const spots = fill(sorted, room, rule, false) ?? []
      const area = spots.reduce((a, s) => a + (areaOf.get(s.piece) ?? 0), 0)
      if (area > bestArea + EPS) {
        best = spots
        bestArea = area
      }
    }
  }
  return best
}

/** Above this many parts on a sheet, trying every mix of them takes too long. */
const MIX_PARTS = 12

/**
 * Where each part goes, sheet by sheet. Throws, naming the part, when one is
 * larger than a sheet either way round.
 */
export function packPieces(pieces: Pick<Piece, 'name' | 'width' | 'height'>[], o: SheetOptions): Spot[][] {
  const room = { w: o.width - 2 * o.margin + o.gap, h: o.height - 2 * o.margin + o.gap }
  if (!(room.w > o.gap && room.h > o.gap)) throw new Error('The sheet is too small for its margins.')
  const space = room.w * room.h
  // parts of the same name and size can stand in for each other
  const kinds: { name: string; w: number; h: number; left: number[] }[] = []
  pieces.forEach((p, i) => {
    const w = p.width + o.gap
    const h = p.height + o.gap
    const kind = kinds.find((k) => k.name === p.name && Math.abs(k.w - w) < EPS && Math.abs(k.h - h) < EPS)
    if (kind) kind.left.push(i)
    else kinds.push({ name: p.name, w, h, left: [i] })
  })
  const large = kinds.filter((k) => !((k.w <= room.w + EPS && k.h <= room.h + EPS) || (k.h <= room.w + EPS && k.w <= room.h + EPS)))
  if (large.length > 0) {
    const named = large.map((k) => `the ${k.name.toLowerCase()}, ${+(k.w - o.gap).toFixed(1)} × ${+(k.h - o.gap).toFixed(1)} mm,`)
    const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(' ')} and ${named[named.length - 1]}`
    throw new Error(
      `${list.charAt(0).toUpperCase()}${list.slice(1)} ${large.length === 1 ? 'does' : 'do'} not fit on a sheet of ${+o.width.toFixed(1)} × ${+o.height.toFixed(1)} mm with its margins. Make the crate smaller, or the sheet larger.`
    )
  }
  const sheets: Spot[][] = []
  while (kinds.some((k) => k.left.length > 0)) {
    const most = kinds.map((k) => Math.min(k.left.length, Math.floor(space / (k.w * k.h) + EPS)))
    let spots: Spot[] | null = null
    if (most.reduce((a, n) => a + n, 0) <= MIX_PARTS) {
      let mixes: number[][] = [[]]
      for (const n of most) mixes = mixes.flatMap((m) => Array.from({ length: n + 1 }, (_, k) => [...m, k]))
      const area = (m: number[]): number => m.reduce((a, n, j) => a + n * kinds[j].w * kinds[j].h, 0)
      const fitting = mixes.filter((m) => area(m) > 0 && area(m) <= space + EPS).sort((a, b) => area(b) - area(a))
      for (const m of fitting) {
        spots = fitAll(
          m.flatMap((n, j) => kinds[j].left.slice(0, n).map((i) => ({ i, w: kinds[j].w, h: kinds[j].h }))),
          room
        )
        if (spots) break
      }
    }
    if (!spots) spots = fitMost(kinds.flatMap((k) => k.left.map((i) => ({ i, w: k.w, h: k.h }))), room)
    const taken = new Set(spots.map((s) => s.piece))
    for (const k of kinds) k.left = k.left.filter((i) => !taken.has(i))
    sheets.push(spots.map((s) => ({ ...s, x: o.margin + s.x, y: o.margin + s.y })).sort((a, b) => a.y - b.y || a.x - b.x))
  }
  return sheets
}

/** A part in its place on a sheet. */
function placed(piece: Piece, spot: Spot): Region {
  return piece.outline.map((ring) => ring.map((p) => (spot.turned ? { x: spot.x + piece.height - p.y, y: spot.y + p.x } : { x: spot.x + p.x, y: spot.y + p.y })))
}

export interface CrateSheet {
  group: FlatGroup
  page: Rect
  /** names of the parts on it, with how many of each */
  parts: { name: string; count: number }[]
}

export interface CrateSheets {
  sheets: CrateSheet[]
  /** how much of the sheets the parts take, from 0 to 1 */
  used: number
}

/** The files to cut, one a sheet: red cut lines in a group with the id "cut", on a page the size of the sheet. */
export function crateSheets(pieces: Piece[], o: SheetOptions): CrateSheets {
  const spots = packPieces(pieces, o)
  const sheets = spots.map((list): CrateSheet => {
    const children: FlatNode[] = list.map((spot) => ({ type: 'path', subpaths: regionToCurves(placed(pieces[spot.piece], spot)), style: cutStyle() }))
    const parts: { name: string; count: number }[] = []
    for (const spot of list) {
      const name = pieces[spot.piece].name
      const known = parts.find((p) => p.name === name)
      if (known) known.count++
      else parts.push({ name, count: 1 })
    }
    return { group: { type: 'group', children: [{ type: 'group', id: 'cut', label: 'Cut', children }] }, page: { x: 0, y: 0, width: o.width, height: o.height }, parts }
  })
  const area = pieces.reduce((a, p) => a + p.area, 0)
  return { sheets, used: sheets.length ? area / (sheets.length * o.width * o.height) : 0 }
}

/** The colour of a sheet in the preview, and of its edge. Not part of the files. */
export const SHEET_FILL = '#ffffff'
export const SHEET_EDGE = '#b7bec8'

/** Every sheet one under the other, for the preview. */
export function sheetsPreview(made: CrateSheets): { group: FlatGroup; bounds: Rect } {
  const page = made.sheets[0]?.page ?? { x: 0, y: 0, width: 1, height: 1 }
  const between = Math.max(page.width, page.height) * 0.06
  const children: FlatNode[] = made.sheets.map((sheet, k) => {
    const dy = k * (page.height + between)
    const paper: FlatNode = {
      type: 'path',
      subpaths: regionToCurves([
        [
          { x: 0, y: dy },
          { x: page.width, y: dy },
          { x: page.width, y: dy + page.height },
          { x: 0, y: dy + page.height }
        ]
      ]),
      style: { fill: SHEET_FILL, stroke: SHEET_EDGE, strokeWidth: 0.3, fillRule: 'nonzero', opacity: 1, extra: {} }
    }
    return { type: 'group', children: [paper, transformGroup(sheet.group, translate(0, dy))] }
  })
  const count = Math.max(1, made.sheets.length)
  return { group: { type: 'group', children }, bounds: { x: 0, y: 0, width: page.width, height: count * page.height + (count - 1) * between } }
}

/** Names for the files: one when there is a single sheet, numbered when there are more. */
export function crateFileNames(sheets: number): string[] {
  if (sheets <= 1) return ['crate parts.svg']
  const digits = String(sheets).length
  return Array.from({ length: sheets }, (_, i) => `crate sheet ${String(i + 1).padStart(digits, '0')} of ${sheets}.svg`)
}
