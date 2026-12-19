/**
 * Big signs: a design larger than the laser bed split into pieces that join,
 * each piece a file of its own with its part of the artwork, so that it is
 * engraved and cut in one job and the engraving runs on across the joins.
 *
 * Sizes are in millimetres, y downward, the design's top left corner at 0,0.
 * The board is split on a grid; each line of the grid between two pieces is
 * a join, with a knob (jigsaw), a dovetail, or nothing (straight, for a sign
 * glued to a backing board). A knob sits in the middle of each stretch of a
 * join, and points to one piece or the other in turn. A backing board can be
 * cut in pieces too, its joins set half a piece off those in front.
 *
 * Each piece is drawn larger by half the kerf, so it comes out at its size,
 * and smaller by half the fit, so the joins have that much play.
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, flattenSubpath, grow, overlap, piecesOf, regionArea, regionBounds, regionOf } from '../shape/region'
import { CUT_COLOR, normalizeColor, scoreStyle } from '../svg/laser'
import type { FlatGroup, FlatImage, FlatNode, FlatPath, Rect } from '../svg/types'

export type JoinShape = 'jigsaw' | 'dovetail' | 'straight'
export type BoardShape = 'design' | 'rectangle' | 'rounded'

export interface SplitOptions {
  /** the design, in millimetres, its top left corner at 0,0 */
  art: FlatGroup
  width: number
  height: number
  board: BoardShape
  /** room round the design, for a rectangular board */
  margin: number
  corner: number
  join: JoinShape
  /** 0 for as few as fit the bed */
  columns: number
  rows: number
  bed: { width: number; height: number }
  /** kept free on the bed round each piece */
  bedMargin: number
  kerf: number
  fit: number
  backing: boolean
  marks: boolean
}

export interface SignPiece {
  /** counted along the rows, from 1 */
  number: number
  column: number
  row: number
  /** y downward, where it is in the sign */
  region: Region
  bounds: Rect
  /** it fits the bed only turned a quarter */
  turned: boolean
}

export interface SplitSign {
  board: Region
  bounds: Rect
  columns: number
  rows: number
  pieces: SignPiece[]
  backing: SignPiece[]
  /** the joins, for the picture */
  joins: Pt[][]
  /** score marks across the joins */
  marks: Pt[][]
  warnings: string[]
}

/** How far past the board the outer lines of the grid run, so nothing of the board is left out. */
const BEYOND = 20
/** Knobs: width as a share of the shorter side of a piece, and its least and largest size. */
const KNOB_SHARE = 0.2
const KNOB_LEAST = 12
const KNOB_MOST = 40
/** The marks across a join: how long, and where along each stretch. */
const MARK = 8
const MARK_AT = [0.2, 0.8]

const mm = (v: number): string => String(+v.toFixed(1))

/** The shape of a knob from (0,0) along +x for `w`, pointing to +y: points between its two feet. */
function knobShape(join: Exclude<JoinShape, 'straight'>, w: number): Pt[] {
  if (join === 'dovetail') {
    return [
      { x: -0.35 * w, y: 0 },
      { x: -0.55 * w, y: 0.8 * w },
      { x: 0.55 * w, y: 0.8 * w },
      { x: 0.35 * w, y: 0 }
    ]
  }
  // a neck 0.6 w wide and a round head w across
  const r = 0.5 * w
  const cy = 0.25 * w + Math.sqrt(r * r - 0.09 * w * w)
  const a0 = Math.atan2(0.25 * w - cy, -0.3 * w)
  const a1 = Math.atan2(0.25 * w - cy, 0.3 * w) - 2 * Math.PI
  const out: Pt[] = [
    { x: -0.3 * w, y: 0 },
    { x: -0.3 * w, y: 0.25 * w }
  ]
  const steps = 40
  for (let i = 1; i < steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps
    out.push({ x: r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  out.push({ x: 0.3 * w, y: 0.25 * w }, { x: 0.3 * w, y: 0 })
  return out
}

/** How far a knob reaches out of its line. */
function knobReach(join: JoinShape, w: number): number {
  return join === 'straight' ? 0 : join === 'dovetail' ? 0.8 * w : 0.25 * w + Math.sqrt(0.16) * w + 0.5 * w
}

/** Inside a region, counting its rings even-odd. */
function inside(region: Region, p: Pt): boolean {
  let n = 0
  for (const ring of region) {
    let c = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]
      const b = ring[j]
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
    }
    if (c) n++
  }
  return n % 2 === 1
}

/**
 * A stretch of a join from p0 to p1, with a knob in the middle of the part between q0 and q1
 * (the stretch itself, before it is run on past the board), pointing to the left of the way it
 * runs or, `flip`, to the right. Straight where the knob would not fit, or would leave the board.
 */
function stretch(p0: Pt, p1: Pt, q0: Pt, q1: Pt, join: JoinShape, w: number, flip: boolean, board: Region): Pt[] {
  const len = Math.hypot(q1.x - q0.x, q1.y - q0.y)
  if (join === 'straight' || len < 2.5 * w) return [p0, p1]
  const ux = (q1.x - q0.x) / len
  const uy = (q1.y - q0.y) / len
  // the left of the way it runs, y downward
  const side = flip ? -1 : 1
  const nx = uy * side
  const ny = -ux * side
  const mid = { x: (q0.x + q1.x) / 2, y: (q0.y + q1.y) / 2 }
  const knob = knobShape(join, w).map((k) => ({ x: mid.x + ux * k.x + nx * k.y, y: mid.y + uy * k.x + ny * k.y }))
  // the knob and the room round it on both sides of the line have to be on the board
  // the knob itself, and its mirror across the line: the piece it reaches out of needs room there too
  const mirror = (k: Pt): Pt => {
    const d = (k.x - mid.x) * nx + (k.y - mid.y) * ny
    return { x: k.x - 2 * d * nx, y: k.y - 2 * d * ny }
  }
  const test = [...knob, ...knob.map(mirror)]
  if (!test.every((k) => inside(board, k))) return [p0, p1]
  return [p0, ...knob, p1]
}

/** The board: the design's own cut outline, or a rectangle round it, square or rounded. */
export function boardOf(o: Pick<SplitOptions, 'art' | 'width' | 'height' | 'board' | 'margin' | 'corner'>): Region {
  if (o.board === 'design') {
    const cuts: Subpath[] = []
    walk(o.art, (path) => {
      if (path.style.stroke && normalizeColor(path.style.stroke) === CUT_COLOR) cuts.push(...path.subpaths.filter((sp) => sp.closed))
    })
    const region = regionOf(cuts, 'evenodd')
    if (regionArea(region) <= 0) throw new Error('The design has no closed red cut line to take as the board. Choose a rectangular board.')
    return region
  }
  const m = Math.max(0, o.margin)
  const w = o.width + 2 * m
  const h = o.height + 2 * m
  const r = o.board === 'rounded' ? Math.max(0, Math.min(o.corner, w / 2, h / 2)) : 0
  const ring: Ring = []
  if (r < 0.01) {
    ring.push({ x: -m, y: -m }, { x: o.width + m, y: -m }, { x: o.width + m, y: o.height + m }, { x: -m, y: o.height + m })
  } else {
    const corners: [number, number, number][] = [
      [o.width + m - r, -m + r, -Math.PI / 2],
      [o.width + m - r, o.height + m - r, 0],
      [-m + r, o.height + m - r, Math.PI / 2],
      [-m + r, -m + r, Math.PI]
    ]
    for (const [cx, cy, a0] of corners) for (let i = 0; i <= 10; i++) ring.push({ x: cx + r * Math.cos(a0 + (Math.PI / 2) * (i / 10)), y: cy + r * Math.sin(a0 + (Math.PI / 2) * (i / 10)) })
  }
  return [ring]
}

function walk(group: FlatGroup, f: (path: FlatPath) => void): void {
  for (const c of group.children) {
    if (c.type === 'group') walk(c, f)
    else if (c.type === 'path') f(c)
  }
}

/** Columns and rows: as asked, or the fewest pieces that each fit the bed, either way round. */
function gridFor(b: Rect, o: SplitOptions, reach: number): { columns: number; rows: number } {
  if (o.columns > 0 && o.rows > 0) return { columns: Math.round(o.columns), rows: Math.round(o.rows) }
  const bw = o.bed.width - 2 * o.bedMargin
  const bh = o.bed.height - 2 * o.bedMargin
  const fits = (w: number, h: number): boolean => (w <= bw && h <= bh) || (h <= bw && w <= bh)
  let best: { columns: number; rows: number } | null = null
  for (let n = 1; n <= 400 && !best; n++) {
    for (let c = 1; c <= n; c++) {
      if (n % c !== 0) continue
      const r = n / c
      if (o.columns > 0 && c !== Math.round(o.columns)) continue
      if (o.rows > 0 && r !== Math.round(o.rows)) continue
      // a piece is a cell, with knobs reaching out of up to two of its sides each way
      const w = b.width / c + Math.min(2, c - 1) * reach + o.kerf
      const h = b.height / r + Math.min(2, r - 1) * reach + o.kerf
      if (fits(w, h)) {
        // of the grids with this many pieces, the one with the squarest pieces
        if (!best || Math.abs(Math.log(b.width / c / (b.height / r))) < Math.abs(Math.log(b.width / best.columns / (b.height / best.rows)))) best = { columns: c, rows: r }
      }
    }
  }
  if (!best) throw new Error('The sign is too large to split into pieces that fit the bed.')
  return best
}

export function splitSign(o: SplitOptions): SplitSign {
  if (!(o.width > 0 && o.height > 0)) throw new Error('The design has no size.')
  if (!(o.bed.width > 2 * o.bedMargin && o.bed.height > 2 * o.bedMargin)) throw new Error('The bed is too small for its margins.')
  const board = boardOf(o)
  const b = regionBounds(board)!
  const warnings: string[] = []
  // knob size from a first guess at the grid
  const guess = gridFor(b, o, 0)
  const unitGuess = Math.min(b.width / guess.columns, b.height / guess.rows)
  const w = Math.max(KNOB_LEAST, Math.min(KNOB_MOST, KNOB_SHARE * unitGuess))
  const reach = knobReach(o.join, w)
  const { columns: c, rows: r } = gridFor(b, o, reach)
  if (!(c >= 1 && r >= 1 && c * r <= 400)) throw new Error('Ask for 1 to 400 pieces.')

  const xs = Array.from({ length: c + 1 }, (_, i) => b.x + (b.width * i) / c)
  const ys = Array.from({ length: r + 1 }, (_, j) => b.y + (b.height * j) / r)
  const X = (i: number): number => (i === 0 ? xs[0] - BEYOND : i === c ? xs[c] + BEYOND : xs[i])
  const Y = (j: number): number => (j === 0 ? ys[0] - BEYOND : j === r ? ys[r] + BEYOND : ys[j])
  // each stretch of each join, worked out once so both pieces beside it share it
  const down: Pt[][][] = []
  const across: Pt[][][] = []
  for (let i = 0; i <= c; i++) {
    down.push([])
    for (let j = 0; j < r; j++) {
      const p0 = { x: X(i), y: Y(j) }
      const p1 = { x: X(i), y: Y(j + 1) }
      const inner = i > 0 && i < c
      down[i].push(inner ? stretch(p0, p1, { x: xs[i], y: ys[j] }, { x: xs[i], y: ys[j + 1] }, o.join, w, (i + j) % 2 === 1, board) : [p0, p1])
    }
  }
  for (let j = 0; j <= r; j++) {
    across.push([])
    for (let i = 0; i < c; i++) {
      const p0 = { x: X(i), y: Y(j) }
      const p1 = { x: X(i + 1), y: Y(j) }
      const inner = j > 0 && j < r
      across[j].push(inner ? stretch(p0, p1, { x: xs[i], y: ys[j] }, { x: xs[i + 1], y: ys[j] }, o.join, w, (i + j) % 2 === 0, board) : [p0, p1])
    }
  }

  const bw = o.bed.width - 2 * o.bedMargin
  const bh = o.bed.height - 2 * o.bedMargin
  const pieces: SignPiece[] = []
  for (let j = 0; j < r; j++) {
    for (let i = 0; i < c; i++) {
      const top = across[j][i]
      const right = down[i + 1][j]
      const bottom = [...across[j + 1][i]].reverse()
      const left = [...down[i][j]].reverse()
      const cell: Ring = [...top.slice(0, -1), ...right.slice(0, -1), ...bottom.slice(0, -1), ...left.slice(0, -1)]
      const region = overlap(board, [cell])
      if (regionArea(region) < 1) continue
      const bounds = regionBounds(grow(region, o.kerf / 2))!
      const flat = bounds.width <= bw && bounds.height <= bh
      const turned = !flat && bounds.height <= bw && bounds.width <= bh
      if (!flat && !turned) warnings.push(`Piece ${pieces.length + 1} is ${mm(bounds.width)} × ${mm(bounds.height)} mm, larger than the bed: split the sign into more pieces.`)
      if (piecesOf(region).length > 1) warnings.push(`Piece ${pieces.length + 1} is in ${piecesOf(region).length} parts, where the board's outline leaves the grid.`)
      pieces.push({ number: pieces.length + 1, column: i + 1, row: j + 1, region, bounds, turned })
    }
  }

  // a backing board in pieces, its joins half a piece off those in front
  const backing: SignPiece[] = []
  if (o.backing) {
    const bx = [b.x - BEYOND, ...xs.slice(0, -1).map((x, i) => x + (xs[i + 1] - x) / 2), b.x + b.width + BEYOND]
    const by = [b.y - BEYOND, ...ys.slice(0, -1).map((y, j) => y + (ys[j + 1] - y) / 2), b.y + b.height + BEYOND]
    for (let j = 0; j + 1 < by.length; j++) {
      for (let i = 0; i + 1 < bx.length; i++) {
        const cell: Ring = [
          { x: bx[i], y: by[j] },
          { x: bx[i + 1], y: by[j] },
          { x: bx[i + 1], y: by[j + 1] },
          { x: bx[i], y: by[j + 1] }
        ]
        const region = overlap(board, [cell])
        if (regionArea(region) < 1) continue
        const bounds = regionBounds(grow(region, o.kerf / 2))!
        const turned = !(bounds.width <= bw && bounds.height <= bh) && bounds.height <= bw && bounds.width <= bh
        backing.push({ number: backing.length + 1, column: i + 1, row: j + 1, region, bounds, turned })
      }
    }
  }

  // the joins for the picture, and marks across them near each end of every stretch
  const joins: Pt[][] = []
  const marks: Pt[][] = []
  const markAcross = (p: Pt, q: Pt): void => {
    for (const t of MARK_AT) {
      const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }
      const len = Math.hypot(q.x - p.x, q.y - p.y)
      const nx = -(q.y - p.y) / len
      const ny = (q.x - p.x) / len
      const a = { x: m.x - (nx * MARK) / 2, y: m.y - (ny * MARK) / 2 }
      const z = { x: m.x + (nx * MARK) / 2, y: m.y + (ny * MARK) / 2 }
      if (inside(board, a) && inside(board, z)) marks.push([a, z])
    }
  }
  for (let i = 1; i < c; i++)
    for (let j = 0; j < r; j++) {
      joins.push(...clipLine(down[i][j], board, 0.5))
      if (o.marks) markAcross({ x: xs[i], y: ys[j] }, { x: xs[i], y: ys[j + 1] })
    }
  for (let j = 1; j < r; j++)
    for (let i = 0; i < c; i++) {
      joins.push(...clipLine(across[j][i], board, 0.5))
      if (o.marks) markAcross({ x: xs[i], y: ys[j] }, { x: xs[i + 1], y: ys[j] })
    }
  if (o.join === 'straight' && !o.backing && pieces.length > 1) warnings.push('Straight joins hold only when glued to a backing: add the backing board, or choose knobs or dovetails.')
  return { board, bounds: b, columns: c, rows: r, pieces, backing, joins, marks, warnings }
}

/** The parts of an open line that lie inside a region. */
export function clipLine(points: Pt[], region: Region, step = 0.25): Pt[][] {
  const out: Pt[][] = []
  let run: Pt[] = []
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]
    const b = points[k + 1]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let s = 0; s < n; s++) {
      const p = { x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n }
      const q = { x: a.x + ((b.x - a.x) * (s + 1)) / n, y: a.y + ((b.y - a.y) * (s + 1)) / n }
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      if (inside(region, mid)) {
        if (run.length === 0) run.push(p)
        run.push(q)
      } else if (run.length) {
        out.push(run)
        run = []
      }
    }
  }
  if (run.length) out.push(run)
  return out
}

function polyline(points: Pt[], closed = false): Subpath {
  const segs = []
  for (let i = 1; i < points.length; i++) segs.push(lineSeg(points[i - 1], points[i]))
  return { start: points[0], segs, closed }
}

/** The design's art over one piece: fills cut to the piece, lines clipped to it. Pictures are given back to be cut by the caller. */
export function artOver(art: FlatGroup, region: Region, dropCuts: boolean): { group: FlatGroup; images: FlatImage[] } {
  const images: FlatImage[] = []
  const visit = (g: FlatGroup): FlatGroup => {
    const children: FlatNode[] = []
    for (const node of g.children) {
      if (node.type === 'group') {
        const inner = visit(node)
        if (inner.children.length) children.push(inner)
      } else if (node.type === 'image') {
        images.push(node)
      } else {
        const st = node.style
        const isCut = !!st.stroke && normalizeColor(st.stroke) === CUT_COLOR
        if (isCut && dropCuts) continue
        if (st.fill) {
          const fill = overlap(regionOf(node.subpaths, st.fillRule), region)
          if (fill.length) children.push({ ...node, subpaths: regionToCurves(fill), style: { ...st, stroke: null } })
        }
        if (st.stroke) {
          const lines = node.subpaths.flatMap((sp) => {
            const pts = flattenSubpath(sp)
            if (sp.closed && pts.length > 1) pts.push(pts[0])
            return clipLine(pts, region).map((run) => polyline(run))
          })
          if (lines.length) children.push({ ...node, subpaths: lines, style: { ...st, fill: null } })
        }
      }
    }
    return { ...g, children }
  }
  return { group: visit(art), images }
}

/** The marks across the joins that fall on a piece, as score lines. */
export function marksOver(marks: Pt[][], region: Region): FlatNode | null {
  const lines = marks.flatMap((m) => clipLine(m, region, 0.1)).map((run) => polyline(run))
  return lines.length ? { type: 'path', subpaths: lines, style: scoreStyle() } : null
}
