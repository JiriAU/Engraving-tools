/**
 * Mazes with exactly one way through: square ones from a grid of cells, and
 * round ones from rings of cells round a middle. The paths are dug by the
 * usual depth-first method, taking turns at random from a seed, so the same
 * seed gives the same maze.
 *
 * With one way between any two cells there are no loops, so no wall stands
 * free of the rest: a maze cut from a board stays in one piece.
 */

import type { Pt } from '../bezier/cubic'
import { hash01 } from '../random'
import { type Region, circle, regionBounds, strokeAll, subtract } from '../shape/region'
import type { ArtDraft, ArtLine } from './output'

export type MazeShape = 'square' | 'round'

export interface MazeInput {
  shape: MazeShape
  /** square: cells across and down */
  columns: number
  rows: number
  /** square: the size of the maze over the middle of its outer walls */
  width: number
  height: number
  /** round: the diameter over the middle of its outer wall, and the rings of cells */
  diameter: number
  rings: number
  seed: number
}

/** More cells than this take long to draw and longer to engrave. */
export const MOST_CELLS = 20000

/** A maze as cells and the openings dug between them. */
export interface Maze {
  /** each cell's neighbours, by number */
  next: number[][]
  /** pairs of cells with an opening between them, as "a-b" with a < b */
  open: Set<string>
  start: number
  goal: number
}

const key = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`)

/** Digs the paths: from the start, step to a neighbour not yet reached, picked at random; back up when there is none. */
export function dig(next: number[][], start: number, seed: number): Set<string> {
  const open = new Set<string>()
  const seen = new Uint8Array(next.length)
  const stack = [start]
  seen[start] = 1
  let step = 0
  while (stack.length > 0) {
    const cell = stack[stack.length - 1]
    const fresh = next[cell].filter((n) => !seen[n])
    if (fresh.length === 0) {
      stack.pop()
      continue
    }
    const pick = fresh[Math.floor(hash01(seed, step++, 1) * fresh.length)]
    open.add(key(cell, pick))
    seen[pick] = 1
    stack.push(pick)
  }
  return open
}

/** The cells on the way from one cell to another, both included. */
export function wayThrough(maze: Maze): number[] {
  const from = new Int32Array(maze.next.length).fill(-1)
  from[maze.start] = maze.start
  const queue = [maze.start]
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]
    if (cell === maze.goal) break
    for (const n of maze.next[cell]) {
      if (from[n] < 0 && maze.open.has(key(cell, n))) {
        from[n] = cell
        queue.push(n)
      }
    }
  }
  const way = [maze.goal]
  while (way[way.length - 1] !== maze.start && from[way[way.length - 1]] >= 0) way.push(from[way[way.length - 1]])
  return way.reverse()
}

export interface MazeDrawing {
  maze: Maze
  /** the middle lines of the walls */
  walls: ArtLine[]
  /** the way from the entrance to the exit, through the middles of the cells */
  way: Pt[]
  /** the area inside the outer wall, along its middle */
  inside: Region
  /** square: a cell's size; round: the width of a ring */
  cell: number
  bounds: { x: number; y: number; width: number; height: number }
}

/** Runs of wall pieces that follow on from each other joined into longer lines. */
function joinRuns(pieces: [Pt, Pt][]): ArtLine[] {
  const lines: ArtLine[] = []
  for (const [a, b] of pieces) {
    const last = lines[lines.length - 1]
    const end = last?.points[last.points.length - 1]
    if (end && Math.hypot(end.x - a.x, end.y - a.y) < 1e-9) last.points.push(b)
    else lines.push({ points: [a, b], closed: false })
  }
  return lines
}

function squareMaze(input: MazeInput): MazeDrawing {
  const cols = Math.round(input.columns)
  const rows = Math.round(input.rows)
  if (!(cols >= 2 && rows >= 2)) throw new Error('A maze needs at least 2 cells each way.')
  if (cols * rows > MOST_CELLS) throw new Error(`That is ${cols * rows} cells. ${MOST_CELLS} is the most.`)
  if (!(input.width > 0 && input.height > 0)) throw new Error('The maze needs a size.')
  const cw = input.width / cols
  const ch = input.height / rows
  const at = (c: number, r: number): number => r * cols + c
  const next: number[][] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const n: number[] = []
      if (c > 0) n.push(at(c - 1, r))
      if (c < cols - 1) n.push(at(c + 1, r))
      if (r > 0) n.push(at(c, r - 1))
      if (r < rows - 1) n.push(at(c, r + 1))
      next.push(n)
    }
  }
  // in at the top left, out at the bottom right
  const start = at(0, 0)
  const goal = at(cols - 1, rows - 1)
  const open = dig(next, start, input.seed)
  const maze = { next, open, start, goal }
  const across: [Pt, Pt][] = []
  const down: [Pt, Pt][] = []
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c < cols; c++) {
      // the wall above cell (c, r); the top and bottom edges have the entrance and the exit in them
      const wall = r === 0 ? c !== 0 : r === rows ? c !== cols - 1 : !open.has(key(at(c, r - 1), at(c, r)))
      if (wall) across.push([{ x: c * cw, y: r * ch }, { x: (c + 1) * cw, y: r * ch }])
    }
  }
  for (let c = 0; c <= cols; c++) {
    for (let r = 0; r < rows; r++) {
      const wall = c === 0 || c === cols || !open.has(key(at(c - 1, r), at(c, r)))
      if (wall) down.push([{ x: c * cw, y: r * ch }, { x: c * cw, y: (r + 1) * ch }])
    }
  }
  const middle = (cell: number): Pt => ({ x: ((cell % cols) + 0.5) * cw, y: (Math.floor(cell / cols) + 0.5) * ch })
  const way = [{ x: 0.5 * cw, y: 0 }, ...wayThrough(maze).map(middle), { x: (cols - 0.5) * cw, y: input.height }]
  const inside: Region = [
    [
      { x: 0, y: 0 },
      { x: input.width, y: 0 },
      { x: input.width, y: input.height },
      { x: 0, y: input.height }
    ]
  ]
  return { maze, walls: [...joinRuns(across), ...joinRuns(down)], way, inside, cell: Math.min(cw, ch), bounds: { x: 0, y: 0, width: input.width, height: input.height } }
}

/** Points along an arc of a circle about (cx, cy), clockwise from the top, close enough to stay within a hundredth of a millimetre. */
function arc(cx: number, cy: number, r: number, from: number, to: number): Pt[] {
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / (2 * Math.acos(Math.max(0, 1 - 0.01 / r)))))
  const pts: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps
    pts.push({ x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) })
  }
  return pts
}

function roundMaze(input: MazeInput): MazeDrawing {
  const rings = Math.round(input.rings)
  if (!(rings >= 2)) throw new Error('A round maze needs at least 2 rings.')
  if (!(input.diameter > 0)) throw new Error('The maze needs a size.')
  const R = input.diameter / 2
  // the middle is one round cell three rings wide across; each ring around it is a ring wide
  const w = R / (rings + 1.5)
  /** where ring i starts */
  const radiusAt = (i: number): number => (i === 0 ? 0 : (i + 0.5) * w)
  // cells in each ring: as many as keep them about as long as they are wide, doubling as the rings grow
  const counts = [1, 6]
  for (let i = 2; i <= rings; i++) {
    const prev = counts[i - 1]
    const round = (2 * Math.PI * (radiusAt(i) + w / 2)) / w
    counts.push(round / prev >= 2 ? prev * 2 : prev)
  }
  const total = counts.reduce((a, b) => a + b, 0)
  if (total > MOST_CELLS) throw new Error(`That is ${total} cells. ${MOST_CELLS} is the most.`)
  const first: number[] = []
  let n = 0
  for (const c of counts) {
    first.push(n)
    n += c
  }
  const id = (i: number, j: number): number => first[i] + (((j % counts[i]) + counts[i]) % counts[i])
  const next: number[][] = Array.from({ length: total }, () => [])
  const link = (a: number, b: number): void => {
    next[a].push(b)
    next[b].push(a)
  }
  for (let i = 1; i <= rings; i++) {
    for (let j = 0; j < counts[i]; j++) {
      if (counts[i] > 1) link(id(i, j), id(i, j + 1))
      // the cell inside: rings double, so it takes the cell whose share of the circle holds this one
      link(id(i, j), i === 1 ? 0 : id(i - 1, Math.floor((j * counts[i - 1]) / counts[i])))
    }
  }
  // in from the outside at the top, to the middle
  const start = id(rings, 0)
  const goal = 0
  const open = dig(next, start, input.seed)
  const maze = { next, open, start, goal }
  const cx = R
  const cy = R
  const walls: ArtLine[] = []
  for (let i = 1; i <= rings; i++) {
    const r0 = radiusAt(i)
    const r1 = i === rings ? R : radiusAt(i + 1)
    const step = (2 * Math.PI) / counts[i]
    // the wall on the inner side of each cell, joined into runs along the ring
    const runs: { from: number; to: number; points: Pt[] }[] = []
    for (let j = 0; j < counts[i]; j++) {
      const inner = i === 1 ? 0 : id(i - 1, Math.floor((j * counts[i - 1]) / counts[i]))
      if (open.has(key(id(i, j), inner))) continue
      const piece = arc(cx, cy, r0, j * step, (j + 1) * step)
      const last = runs[runs.length - 1]
      if (last && last.to === j) {
        last.points.push(...piece.slice(1))
        last.to = j + 1
      } else runs.push({ from: j, to: j + 1, points: piece })
    }
    // a run that ends at the top joins the one that starts there
    if (runs.length >= 2 && runs[0].from === 0 && runs[runs.length - 1].to === counts[i]) {
      const end = runs.pop()!
      runs[0].points = [...end.points, ...runs[0].points.slice(1)]
    }
    for (const run of runs) walls.push({ points: run.points, closed: false })
    // the walls between cells of this ring, across it
    for (let j = 0; j < counts[i]; j++) {
      if (counts[i] > 1 && !open.has(key(id(i, j), id(i, j + 1)))) {
        const a = (j + 1) * step
        walls.push({ points: [{ x: cx + r0 * Math.sin(a), y: cy - r0 * Math.cos(a) }, { x: cx + r1 * Math.sin(a), y: cy - r1 * Math.cos(a) }], closed: false })
      }
    }
  }
  // the outer wall, with the entrance in it over the first cell
  const outerStep = (2 * Math.PI) / counts[rings]
  walls.push({ points: arc(cx, cy, R, outerStep, 2 * Math.PI), closed: false })
  const middle = (cell: number): Pt => {
    if (cell === 0) return { x: cx, y: cy }
    let i = 1
    while (i < rings && cell >= first[i + 1]) i++
    const j = cell - first[i]
    const a = ((j + 0.5) * 2 * Math.PI) / counts[i]
    const r = (radiusAt(i) + (i === rings ? R : radiusAt(i + 1))) / 2
    return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) }
  }
  const entry = outerStep / 2
  const way = [{ x: cx + R * Math.sin(entry), y: cy - R * Math.cos(entry) }, ...wayThrough(maze).map(middle)]
  return { maze, walls, way, inside: [circle(cx, cy, R, 0.01)], cell: w, bounds: { x: 0, y: 0, width: 2 * R, height: 2 * R } }
}

export function mazeDrawing(input: MazeInput): MazeDrawing {
  return input.shape === 'round' ? roundMaze(input) : squareMaze(input)
}

/**
 * The maze to engrave or score: its walls, and the way through as a guide.
 * For cutting, `plate` is the board the paths are cut out of, reaching this
 * far past the outer wall, and the walls stay as the board.
 */
export function maze(input: MazeInput, wall: number, cut: { edge: number } | null, showWay: boolean): ArtDraft & { drawing: MazeDrawing } {
  const drawing = mazeDrawing(input)
  if (!(wall > 0)) throw new Error('The walls need a thickness.')
  if (wall >= drawing.cell * 0.9) throw new Error('The walls are as thick as the paths are wide. Make them thinner, or use fewer cells.')
  const guides = showWay ? [{ points: drawing.way, closed: false }] : undefined
  if (!cut) return { lines: drawing.walls, guides, bounds: grownBy(drawing.bounds, wall / 2), drawing }
  const paths = subtract(drawing.inside, strokeAll(drawing.walls.map((l) => l.points), false, wall, 'round', true))
  const edge = Math.max(wall / 2, cut.edge)
  const b = drawing.bounds
  const plate: Region =
    input.shape === 'round'
      ? [circle(b.x + b.width / 2, b.y + b.height / 2, b.width / 2 + edge, 0.01)]
      : [
          [
            { x: b.x - edge, y: b.y - edge },
            { x: b.x + b.width + edge, y: b.y - edge },
            { x: b.x + b.width + edge, y: b.y + b.height + edge },
            { x: b.x - edge, y: b.y + b.height + edge }
          ]
        ]
  const board = subtract(plate, paths)
  return { region: board, guides, bounds: regionBounds(plate) ?? grownBy(b, edge), drawing }
}

function grownBy(b: { x: number; y: number; width: number; height: number }, d: number): { x: number; y: number; width: number; height: number } {
  return { x: b.x - d, y: b.y - d, width: b.width + 2 * d, height: b.height + 2 * d }
}
