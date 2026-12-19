/**
 * A name puzzle: a child's name as letter pieces that drop into a board, with
 * a base glued under the board so the letters sit in pockets. The letters
 * touch, so the name reads as one shape, or stand apart with board between.
 * Finger notches in the board, or marks for knobs glued on, let small hands
 * lift the letters out.
 *
 * Sizes are in millimetres, y downward, the letters standing on y = 0.
 */

import { type Pt, mapSubpath } from '../bezier/cubic'
import { type Region, type Ring, circle, grow, overlap, piecesOf, regionArea, regionBounds, regionOf, ringContains, roomyPoint, strokeRegion, subtract, unite, withoutHoles } from '../shape/region'
import type { Rect } from '../svg/types'
import type { TextFont } from '../text/font'

/** One letter of the name as a shape, where the font sets it. */
export interface NameLetter {
  char: string
  region: Region
}

/** The name's letters as shapes, capitals `height` tall; spaces are left out. */
export function nameLetters(font: TextFont, name: string, height: number): NameLetter[] {
  const k = height / font.capHeight
  const drawn: Region[] = []
  for (const g of font.glyphs(name)) {
    if (g.subpaths.length === 0) continue
    const subpaths = g.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: (p.x + g.x) * k, y: p.y * k })))
    const region = regionOf(subpaths, 'nonzero')
    if (regionArea(region) > 0) drawn.push(region)
  }
  // ligatures make fewer shapes than characters: then the shapes are numbered
  const chars = Array.from(name).filter((c) => c.trim() !== '')
  return drawn.map((region, i) => ({ char: drawn.length === chars.length ? chars[i] : String(i + 1), region }))
}

export type LetterSpacing = 'touching' | 'apart'
export type BoardShape = 'rectangle' | 'shaped'
export type Lift = 'notches' | 'knobs' | 'none'
export type LoosePart = 'join' | 'drop'

export interface NamePuzzleOptions {
  spacing: LetterSpacing
  /** how far touching letters run into each other */
  overlap: number
  /** the board left between letters standing apart */
  gap: number
  board: BoardShape
  /** board round the name */
  margin: number
  /** corners of a rectangular board */
  corner: number
  lift: Lift
  /** a finger notch's radius */
  notch: number
  /** a knob's diameter */
  knob: number
  /** what to do with a part of a letter that stands on its own, such as the dot of an i */
  loose: LoosePart
  /** width of the bar that joins a loose part */
  bridge: number
  /** a letter narrower than this somewhere is warned about */
  thinnest: number
  kerf: number
  /** room round each letter in its pocket */
  fit: number
}

export const NAME_PUZZLE_DEFAULTS: NamePuzzleOptions = {
  spacing: 'touching',
  overlap: 2,
  gap: 6,
  board: 'rectangle',
  margin: 20,
  corner: 10,
  lift: 'notches',
  notch: 9,
  knob: 12,
  loose: 'join',
  bridge: 5,
  thinnest: 4,
  kerf: 0.15,
  fit: 0.25
}

export interface NamePiece {
  char: string
  /** the letter as it lies in the board, before the kerf and fit */
  shape: Region
  /** the line to cut it out on */
  cut: Region
  /** where a knob goes, for knobs */
  knob: Pt | null
}

export interface NamePuzzle {
  pieces: NamePiece[]
  /** the board's outline, before the kerf */
  board: Region
  /** cut through the board: the letters' pocket and the finger notches */
  pocket: Region
  /** the board's outline to cut, grown by half the kerf */
  boardCut: Region
  /** every letter's shape, for engraving on the base */
  letters: Region
  bounds: Rect
  warnings: string[]
}

const shift = (region: Region, dx: number, dy = 0): Region => region.map((ring) => ring.map((p) => ({ x: p.x + dx, y: p.y + dy })))

function boundsOf(region: Region): Rect {
  return regionBounds(region) ?? { x: 0, y: 0, width: 0, height: 0 }
}

/**
 * How far right `letter` can sit (moved by dx) and just touch `against`:
 * found by halving between a place clear of it and one well into it.
 */
function contact(against: Region, letter: Region): number {
  const a = boundsOf(against)
  const b = boundsOf(letter)
  let clear = a.x + a.width - b.x + 1
  let into = a.x - b.x
  if (regionArea(overlap(against, shift(letter, into))) <= 0) {
    // the shapes miss each other even side by side (a short letter after a tall one's gap): stand them at their boxes
    return a.x + a.width - b.x
  }
  for (let i = 0; i < 24 && clear - into > 0.01; i++) {
    const mid = (clear + into) / 2
    if (regionArea(overlap(against, shift(letter, mid))) > 1e-6) into = mid
    else clear = mid
  }
  return clear
}

/** The shortest bar between two shapes: the closest pair of their points. */
function closestPair(a: Region, b: Region): [Pt, Pt] {
  let best = Infinity
  let pair: [Pt, Pt] = [a[0][0], b[0][0]]
  for (const ra of a)
    for (const p of ra)
      for (const rb of b)
        for (const q of rb) {
          const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2
          if (d < best) {
            best = d
            pair = [p, q]
          }
        }
  return pair
}

/** A letter made one piece: its loose parts joined to the largest by a bar, or left out. */
function onePiece(region: Region, o: NamePuzzleOptions): { shape: Region; dropped: boolean; joined: boolean } {
  const parts = piecesOf(region).sort((x, y) => regionArea(y) - regionArea(x))
  if (parts.length <= 1) return { shape: region, dropped: false, joined: false }
  if (o.loose === 'drop') return { shape: parts[0], dropped: true, joined: false }
  let shape = parts[0]
  for (const part of parts.slice(1)) {
    const [p, q] = closestPair(withoutHoles(part), withoutHoles(shape))
    // run the bar a little into both, so it joins solidly
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
    const ux = (q.x - p.x) / len
    const uy = (q.y - p.y) / len
    const reach = o.bridge / 2
    const bar = strokeRegion(
      [
        { x: p.x - ux * reach, y: p.y - uy * reach },
        { x: q.x + ux * reach, y: q.y + uy * reach }
      ],
      false,
      o.bridge
    )
    shape = unite(shape, part, bar)
  }
  return { shape, dropped: false, joined: true }
}

/** Whether a shape is narrower than `width` anywhere that matters: what a disc that wide cannot reach. */
function thinParts(region: Region, width: number): number {
  const opened = grow(grow(region, -width / 2), width / 2)
  const lost = subtract(region, opened)
  // sharp corners always lose a sliver; count only parts larger than a corner's
  return piecesOf(lost).filter((p) => regionArea(p) > width * width * 0.6).length
}

/** The middle of the lowest stretch of a region's outer outline. */
function lowestPoint(region: Region): Pt {
  const outer = withoutHoles(region)
  let low = -Infinity
  for (const ring of outer) for (const p of ring) low = Math.max(low, p.y)
  let minX = Infinity
  let maxX = -Infinity
  for (const ring of outer)
    for (const p of ring)
      if (p.y > low - 0.5) {
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
      }
  const mid = { x: (minX + maxX) / 2, y: low }
  const inside = (q: Pt): boolean => region.reduce((n, ring) => n + (ringContains(ring, q) ? 1 : 0), 0) % 2 === 1
  if (inside({ x: mid.x, y: low - 1 })) return mid
  // between two feet, as under an A: the foot nearest the middle
  let best = mid
  let far = Infinity
  for (const ring of outer)
    for (const p of ring)
      if (p.y > low - 0.5 && Math.abs(p.x - mid.x) < far && inside({ x: p.x + Math.sign(mid.x - p.x), y: low - 1 })) {
        far = Math.abs(p.x - mid.x)
        best = { x: p.x + Math.sign(mid.x - p.x) * 2, y: low }
      }
  return best
}

export function makeNamePuzzle(letters: NameLetter[], o: NamePuzzleOptions): NamePuzzle {
  if (letters.length === 0) throw new Error('Type a name.')
  if (letters.length > 14) throw new Error('A name puzzle holds up to 14 letters.')
  const warnings: string[] = []

  // each letter one piece, then set along the line touching or apart
  const shapes: { char: string; shape: Region }[] = []
  const dropped: string[] = []
  const joined: string[] = []
  for (const l of letters) {
    const made = onePiece(l.region, o)
    if (made.dropped) dropped.push(l.char)
    if (made.joined) joined.push(l.char)
    shapes.push({ char: l.char, shape: made.shape })
  }
  let placed: Region[] = []
  for (const s of shapes) {
    if (placed.length === 0) {
      const b = boundsOf(s.shape)
      placed.push(shift(s.shape, -b.x))
      continue
    }
    const before = placed[placed.length - 1]
    let dx: number
    if (o.spacing === 'touching') dx = contact(before, s.shape) - Math.max(0, o.overlap)
    else dx = contact(grow(before, Math.max(0, o.gap)), s.shape)
    placed.push(shift(s.shape, dx))
  }
  if (o.spacing === 'apart') {
    // a letter set only against the one before might still reach the one before that
    for (let i = 2; i < placed.length; i++) {
      const behind = unite(...placed.slice(0, i - 1).map((r) => grow(r, Math.max(0, o.gap))))
      if (regionArea(overlap(behind, placed[i])) > 1e-6) {
        const dx = contact(behind, placed[i])
        placed = placed.map((r, j) => (j >= i ? shift(r, dx) : r))
      }
    }
  }

  const letterUnion = unite(...placed)
  // touching letters: where two overlap, the later one is whole and the earlier one gives way
  const pieces: NamePiece[] = placed.map((shape, i) => {
    let own = shape
    if (o.spacing === 'touching' && i < placed.length - 1) own = subtract(shape, unite(...placed.slice(i + 1)))
    const parts = piecesOf(own)
    if (parts.length > 1 && !warnings.some((w) => w.includes(`letter ${shapes[i].char} is cut`))) {
      warnings.push(`The letter ${shapes[i].char} is cut in two by the letter after it. Set the letters apart, or less into each other.`)
    }
    const cut = grow(own, o.kerf / 2 - o.fit)
    return { char: shapes[i].char, shape: own, cut, knob: null }
  })

  if (o.spacing === 'touching') {
    for (let i = 1; i < placed.length; i++) {
      if (regionArea(overlap(grow(placed[i - 1], 0.01), placed[i])) <= 0) warnings.push(`The letters ${shapes[i - 1].char} and ${shapes[i].char} do not meet.`)
    }
  }

  // the board: a rectangle, or the name's own shape grown round it
  let board: Region
  const lb = boundsOf(letterUnion)
  const m = Math.max(3, o.margin)
  if (o.board === 'shaped') {
    board = withoutHoles(grow(grow(letterUnion, m + m / 2), -m / 2))
  } else {
    const w = lb.width + 2 * m
    const h = lb.height + 2 * m
    const r = Math.max(0, Math.min(o.corner, w / 2, h / 2))
    const x0 = lb.x - m
    const y0 = lb.y - m
    const ring: Ring = []
    if (r < 0.01) ring.push({ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h })
    else {
      const corners: [number, number, number][] = [
        [x0 + w - r, y0 + r, -Math.PI / 2],
        [x0 + w - r, y0 + h - r, 0],
        [x0 + r, y0 + h - r, Math.PI / 2],
        [x0 + r, y0 + r, Math.PI]
      ]
      for (const [cx, cy, a0] of corners) for (let i = 0; i <= 12; i++) ring.push({ x: cx + r * Math.cos(a0 + (Math.PI / 2) * (i / 12)), y: cy + r * Math.sin(a0 + (Math.PI / 2) * (i / 12)) })
    }
    board = [ring]
  }

  // the pocket, cut through the board: the letters' shape, made larger by the fit's share on that side
  let pocket = grow(letterUnion, -o.kerf / 2)
  if (o.lift === 'notches') {
    const keep = grow(board, -Math.max(2, o.margin / 4))
    const notches: Region[] = []
    for (const p of pieces) {
      const at = lowestPoint(p.shape)
      const disc: Region = [circle(at.x, at.y, Math.max(3, o.notch), 0.05)]
      notches.push(overlap(subtract(disc, letterUnion), keep))
    }
    pocket = unite(pocket, ...notches.map((n) => grow(n, -o.kerf / 2)))
    if (o.margin < o.notch + 3) warnings.push('The board is narrow under the letters for the finger notches.')
  }
  const list = (chars: string[]): string => {
    const unique = [...new Set(chars)]
    return unique.length === 1 ? `The letter ${unique[0]}` : `The letters ${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`
  }
  if (o.lift === 'knobs') {
    const roomless: string[] = []
    for (const p of pieces) {
      p.knob = roomyPoint(p.shape, o.knob / 2 + 1)
      if (!p.knob) roomless.push(p.char)
    }
    if (roomless.length) warnings.push(`${list(roomless)} ${roomless.length === 1 ? 'has' : 'have'} no room for a ${o.knob} mm knob.`)
  }
  const thin = pieces.filter((p) => thinParts(p.shape, o.thinnest) > 0).map((p) => p.char)
  if (thin.length) warnings.push(`${list(thin)} ${new Set(thin).size === 1 ? 'is' : 'are'} thinner than ${o.thinnest} mm in places and may break: choose a bolder font or larger letters.`)
  if (dropped.length) warnings.push(`Left out the loose parts of ${dropped.join(', ')}.`)
  if (joined.length) warnings.push(`Joined the loose parts of ${joined.join(', ')} to their letters with a bar.`)
  if (o.spacing === 'apart' && o.gap < 3) warnings.push('The board between the letters is very thin.')

  const boardCut = grow(board, o.kerf / 2)
  return { pieces, board, pocket, boardCut, letters: letterUnion, bounds: boundsOf(boardCut), warnings }
}
