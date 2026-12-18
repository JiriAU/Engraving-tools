/**
 * Jigsaw puzzles: the cut lines for a grid of pieces, and a frame or tray to
 * keep the puzzle in.
 *
 * Every edge two pieces share is drawn once, as part of a long line that runs
 * across the whole puzzle from one side to the other, so the laser never cuts
 * a line twice. A knob is three ordinary curves: in to the neck, round the
 * head, and out again. Its place, its lean and its size differ a little from
 * edge to edge, by numbers that depend only on the seed: the same seed gives
 * the same puzzle every time.
 *
 * Everything is in millimetres with y downward, and the puzzle's top-left
 * corner at 0,0.
 */

import { type CubicPts, type Pt, type Subpath, cubicsOf, evalCubic, subpathFromCubics } from '../bezier/cubic'
import { hash01 } from '../random'
import { transformGroup } from '../svg/document'
import { CUT_COLOR, CUT_LAST_COLOR, CUT_SECOND_COLOR, cutStyle } from '../svg/laser'
import { rectPath } from '../svg/shapes'
import { translate } from '../svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

/** classic knobs, larger and rounder knobs for few big pieces, or waves without knobs */
export type PuzzleStyle = 'classic' | 'chunky' | 'wavy'

export interface PuzzleOptions {
  width: number
  height: number
  columns: number
  rows: number
  style: PuzzleStyle
  /** how much the knobs differ from edge to edge, 0 (all alike) to 1 */
  variety: number
  seed: number
  /** radius of the puzzle's four corners */
  radius: number
  /** what the laser burns away: every piece comes out smaller by it */
  kerf: number
}

export interface Puzzle {
  width: number
  height: number
  columns: number
  rows: number
  /** the lines between the rows, each from the left edge to the right */
  across: Subpath[]
  /** the lines between the columns, each from the top edge to the bottom */
  down: Subpath[]
  /** the outside of the puzzle */
  edge: Subpath
  radius: number
  piece: { width: number; height: number }
  /** the narrowest place of a knob's neck as it comes out of the laser, or null for waves */
  neck: number | null
  warnings: string[]
}

export const MOST_PIECES = 2000
/** Room left around the puzzle on the saved page. */
export const PAGE_MARGIN = 2
/** Pieces with a shorter side under this are hard to pick up and lose their knobs. */
export const SMALL_PIECE = 12
/** A neck narrower than this breaks easily. */
export const THIN_NECK = 1.5

// The size of a knob, as a share of the shorter side of a piece: its head is
// two of these wide at the base and reaches about two and a half out.
const KNOB: Record<Exclude<PuzzleStyle, 'wavy'>, { size: number; shift: number }> = {
  classic: { size: 0.1, shift: 0.04 },
  chunky: { size: 0.125, shift: 0.015 }
}
// The height of a wave, likewise.
const WAVE = 0.13

/** What makes one edge differ from the next. All but `flip` are between -1 and 1. */
interface Draw {
  /** which of the two pieces the knob belongs to */
  flip: boolean
  /** a rise in the line before the knob, and after it */
  before: number
  after: number
  /** the knob along the edge, and out from it */
  along: number
  out: number
  /** how far the head leans to one side */
  lean: number
}

const STILL: Draw = { flip: false, before: 0, after: 0, along: 0, out: 0, lean: 0 }

function draw(seed: number, edge: number, variety: number): Draw {
  const r = (channel: number): number => (hash01(seed, edge, channel) * 2 - 1) * variety
  return { flip: hash01(seed, edge, 0) < 0.5, before: r(1), after: r(2), along: r(3), out: r(4), lean: r(5) }
}

/**
 * One edge with a knob, from 0,0 to length,0, as three curves. The knob points
 * to +y, or to -y when flipped. `unit` is the shorter side of a piece: the knob
 * is as large on a long edge as on a short one.
 */
function knobEdge(length: number, unit: number, style: Exclude<PuzzleStyle, 'wavy'>, d: Draw): CubicPts[] {
  const { size, shift } = KNOB[style]
  const side = d.flip ? -1 : 1
  const mid = length / 2 + d.along * shift * unit
  const at = (x: number, y: number): Pt => ({ x, y: y * side })
  // across the line, in units of the knob's size
  const y = (k: number): number => (k * size + d.out * shift) * unit
  const lean = d.lean * shift * unit
  const pinch = at(mid + lean, y(-1))
  const left = at(mid - size * unit, y(1))
  const right = at(mid + size * unit, y(1))
  return [
    [at(0, 0), at(length * 0.2, d.before * shift * unit), pinch, left],
    [left, at(mid - 2 * size * unit - lean, y(3)), at(mid + 2 * size * unit - lean, y(3)), right],
    [right, pinch, at(length * 0.8, d.after * shift * unit), at(length, 0)]
  ]
}

/**
 * One edge as a wave: a single bump to one side. The line is level where it
 * starts and ends, so lines across and lines down meet squarely at the corners
 * of the pieces.
 */
function waveEdge(length: number, unit: number, d: Draw): CubicPts[] {
  const side = d.flip ? -1 : 1
  const high = WAVE * unit * (1 + 0.35 * d.out) * side
  const mid = length * (0.5 + 0.12 * d.along)
  const a = mid / 2
  const b = (mid + length) / 2
  return [
    [{ x: 0, y: 0 }, { x: a, y: 0 }, { x: a, y: high }, { x: mid, y: high }],
    [{ x: mid, y: high }, { x: b, y: high }, { x: b, y: 0 }, { x: length, y: 0 }]
  ]
}

function edgeCurves(length: number, unit: number, style: PuzzleStyle, d: Draw): CubicPts[] {
  return style === 'wavy' ? waveEdge(length, unit, d) : knobEdge(length, unit, style, d)
}

/** The narrowest place between the two sides of a knob's neck, for a knob that is not varied, as a share of `unit`. */
function neckShare(style: Exclude<PuzzleStyle, 'wavy'>): number {
  const [inward, , outward] = knobEdge(1, 1, style, STILL)
  let least = Infinity
  // the neck lies in the later half of the way in and the earlier half of the way out
  for (let i = 0; i <= 40; i++) {
    const p = evalCubic(inward, 0.5 + i / 80)
    for (let j = 0; j <= 40; j++) {
      const q = evalCubic(outward, j / 80)
      least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y))
    }
  }
  return least
}

/** Columns and rows for about so many pieces, with pieces as near to square as the puzzle allows. */
export function gridFor(width: number, height: number, pieces: number): { columns: number; rows: number } {
  const want = Math.max(2, Math.min(MOST_PIECES, Math.round(pieces)))
  let best = { columns: 2, rows: 1 }
  let least = Infinity
  for (let columns = 1; columns <= want; columns++) {
    for (const rows of [Math.floor(want / columns), Math.ceil(want / columns)]) {
      if (rows < 1 || columns * rows < 2) continue
      const shape = Math.abs(Math.log(width / columns / (height / rows)))
      const count = Math.abs(columns * rows - want) / want
      const cost = shape + 2 * count
      if (cost < least - 1e-12) {
        least = cost
        best = { columns, rows }
      }
    }
  }
  return best
}

/** Throws, in words for the user, when the numbers cannot make a puzzle. */
export function makePuzzle(o: PuzzleOptions): Puzzle {
  if (!(o.width > 0) || !(o.height > 0)) throw new Error('The puzzle needs a width and a height.')
  const columns = Math.round(o.columns)
  const rows = Math.round(o.rows)
  if (!(columns >= 1) || !(rows >= 1) || columns * rows < 2) throw new Error('A puzzle needs at least two pieces.')
  if (columns * rows > MOST_PIECES) throw new Error(`That is more than ${MOST_PIECES} pieces. Use fewer.`)
  if (!(o.kerf >= 0) || o.kerf > 2) throw new Error('The kerf has to be between 0 and 2 mm.')
  const piece = { width: o.width / columns, height: o.height / rows }
  const unit = Math.min(piece.width, piece.height)
  const variety = Math.max(0, Math.min(1, o.variety))
  const seed = Math.round(o.seed) || 0

  // A line across is the edges of one row boundary joined end to end; the edges of the lines down are numbered after them.
  const across: Subpath[] = []
  for (let r = 1; r < rows; r++) {
    const y = r * piece.height
    const curves: CubicPts[] = []
    for (let c = 0; c < columns; c++) {
      const x = c * piece.width
      const d = draw(seed, (r - 1) * columns + c, variety)
      for (const k of edgeCurves(piece.width, unit, o.style, d)) curves.push(k.map((p) => ({ x: x + p.x, y: y + p.y })) as CubicPts)
    }
    // it ends on the edge exactly
    curves[curves.length - 1][3] = { x: o.width, y }
    across.push(subpathFromCubics(curves, false)!)
  }
  const down: Subpath[] = []
  const first = (rows - 1) * columns
  for (let c = 1; c < columns; c++) {
    const x = c * piece.width
    const curves: CubicPts[] = []
    for (let r = 0; r < rows; r++) {
      const y = r * piece.height
      const d = draw(seed, first + (c - 1) * rows + r, variety)
      // the same edge, turned to run downward
      for (const k of edgeCurves(piece.height, unit, o.style, d)) curves.push(k.map((p) => ({ x: x + p.y, y: y + p.x })) as CubicPts)
    }
    curves[curves.length - 1][3] = { x, y: o.height }
    down.push(subpathFromCubics(curves, false)!)
  }

  const radius = Math.max(0, Math.min(o.radius, unit / 3))
  const edge = rectPath(0, 0, o.width, o.height, radius, radius)[0]

  const warnings: string[] = []
  const neck = o.style === 'wavy' ? null : neckShare(o.style) * unit - o.kerf
  if (unit < SMALL_PIECE) warnings.push(`The pieces are only ${+unit.toFixed(1)} mm on their shorter side. Under ${SMALL_PIECE} mm they are hard to pick up. Use fewer pieces or make the puzzle larger.`)
  if (neck !== null && neck < THIN_NECK) warnings.push(`The necks of the knobs come out about ${Math.max(0, neck).toFixed(1)} mm wide and break easily. Use fewer pieces or make the puzzle larger.`)
  if (o.style === 'wavy' && columns * rows > 2) warnings.push('Pieces cut with waves do not lock together: the puzzle needs its frame or tray to stay in place.')
  const long = Math.max(piece.width, piece.height) / unit
  if (long > 1.6) warnings.push(`The pieces are ${long.toFixed(1)} times as long as they are wide. Nearer to square looks more like a jigsaw.`)

  return { width: o.width, height: o.height, columns, rows, across, down, edge, radius, piece, neck, warnings }
}

export interface PuzzleFileOptions {
  /** what is engraved first, already in the puzzle's millimetres, or null */
  picture: FlatNode | null
  /** a colour of their own for the lines across, the lines down and the edge, so that the order they are cut in can be set at the laser */
  ordered: boolean
}

function lines(id: string, label: string, color: string, subpaths: Subpath[]): FlatGroup {
  return { type: 'group', id, label, children: subpaths.length ? [{ type: 'path', subpaths, style: cutStyle(color) }] : [] }
}

/**
 * The file to save: the picture, then the lines across, the lines down and the
 * edge last, which keeps the sheet whole while the pieces are cut. `page` is
 * the area of the file.
 */
export function puzzleFile(made: Puzzle, o: PuzzleFileOptions): { group: FlatGroup; page: Rect } {
  const children: FlatNode[] = []
  if (o.picture) children.push({ type: 'group', id: 'engrave', label: 'Engrave', children: [o.picture] })
  if (o.ordered) {
    children.push(lines('cut-across', 'Cut first: lines across', CUT_COLOR, made.across))
    children.push(lines('cut-down', 'Cut second: lines down', CUT_SECOND_COLOR, made.down))
    children.push(lines('cut-edge', 'Cut last: edge', CUT_LAST_COLOR, [made.edge]))
  } else {
    children.push(lines('cut', 'Cut', CUT_COLOR, [...made.across, ...made.down, made.edge]))
  }
  return { group: { type: 'group', children: children.filter((c) => c.type !== 'group' || c.children.length > 0) }, page: { x: -PAGE_MARGIN, y: -PAGE_MARGIN, width: made.width + 2 * PAGE_MARGIN, height: made.height + 2 * PAGE_MARGIN } }
}

export interface TrayOptions {
  /** a frame alone, to glue onto a board of your own, or a frame and the board under it */
  kind: 'frame' | 'tray'
  /** width of the frame around the puzzle */
  border: number
  /** room between the puzzle and the frame, on each side */
  play: number
  kerf: number
}

export interface Tray {
  /** the frame: its outside, then the opening */
  frame: Subpath[]
  /** the board that goes under the frame, or null */
  board: Subpath | null
  /** the outside of frame and board */
  outer: { width: number; height: number }
  /** the opening as drawn */
  opening: { width: number; height: number }
}

/** Throws, in words for the user, when the numbers cannot make a frame. */
export function makeTray(puzzle: { width: number; height: number; radius: number }, o: TrayOptions): Tray {
  if (!(o.border >= 3)) throw new Error('The frame has to be at least 3 mm wide.')
  if (!(o.play >= 0) || o.play > 10) throw new Error('The room around the puzzle has to be between 0 and 10 mm.')
  // The puzzle comes out smaller by the kerf and the opening larger by it, so the opening is drawn smaller by twice the kerf.
  const room = o.play - o.kerf
  const opening = { width: puzzle.width + 2 * room, height: puzzle.height + 2 * room }
  const outer = { width: puzzle.width + 2 * o.play + 2 * o.border, height: puzzle.height + 2 * o.play + 2 * o.border }
  const inner = Math.max(0, puzzle.radius + room)
  const corner = puzzle.radius > 0 ? puzzle.radius + o.play + o.border : Math.min(o.border, 6)
  const x = (outer.width - opening.width) / 2
  const y = (outer.height - opening.height) / 2
  const outside = rectPath(0, 0, outer.width, outer.height, corner, corner)[0]
  return {
    frame: [outside, rectPath(x, y, opening.width, opening.height, inner, inner)[0]],
    board: o.kind === 'tray' ? outside : null,
    outer,
    opening
  }
}

/** Room between the frame and the board in their file. */
export const TRAY_GAP = 4

/** The second file: the frame, and the board beside it for a tray. */
export function trayFile(tray: Tray): { group: FlatGroup; page: Rect } {
  const frame: FlatGroup = { type: 'group', id: 'frame', label: 'Frame', children: [{ type: 'path', subpaths: tray.frame, style: cutStyle() }] }
  const children: FlatNode[] = [frame]
  let width = tray.outer.width
  if (tray.board) {
    const board: FlatGroup = { type: 'group', id: 'board', label: 'Board', children: [{ type: 'path', subpaths: [tray.board], style: cutStyle() }] }
    children.push(transformGroup(board, translate(tray.outer.width + TRAY_GAP, 0)))
    width = 2 * tray.outer.width + TRAY_GAP
  }
  return {
    group: { type: 'group', id: 'cut', label: 'Cut', children },
    page: { x: -PAGE_MARGIN, y: -PAGE_MARGIN, width: width + 2 * PAGE_MARGIN, height: tray.outer.height + 2 * PAGE_MARGIN }
  }
}

/** Points along a line, close enough together to stand for it when lines are tested against each other. */
export function tracePoints(line: Subpath, perCurve = 24): Pt[] {
  const out: Pt[] = [line.start]
  for (const c of cubicsOf(line)) for (let i = 1; i <= perCurve; i++) out.push(evalCubic(c, i / perCurve))
  return out
}
