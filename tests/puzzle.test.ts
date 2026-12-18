import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/renderer/src/core/bezier/cubic'
import { MOST_PIECES, PAGE_MARGIN, type PuzzleOptions, type PuzzleStyle, TRAY_GAP, gridFor, makePuzzle, makeTray, puzzleFile, tracePoints, trayFile } from '../src/renderer/src/core/puzzle/jigsaw'
import { CUT_COLOR, CUT_LAST_COLOR, CUT_SECOND_COLOR, usesColor } from '../src/renderer/src/core/svg/laser'
import type { FlatGroup, FlatImage } from '../src/renderer/src/core/svg/types'

const BASE: PuzzleOptions = { width: 150, height: 100, columns: 6, rows: 4, style: 'classic', variety: 1, seed: 7, radius: 3, kerf: 0.15 }
const STYLES: PuzzleStyle[] = ['classic', 'chunky', 'wavy']

/** How often two lines of points cross. Touching at a shared point counts once. */
function crossings(a: Pt[], b: Pt[]): number {
  const side = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  let n = 0
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) {
      const d1 = side(a[i], a[i + 1], b[j])
      const d2 = side(a[i], a[i + 1], b[j + 1])
      const d3 = side(b[j], b[j + 1], a[i])
      const d4 = side(b[j], b[j + 1], a[i + 1])
      // half-open on both, so a crossing at a point both lists hold is counted once
      if (d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0) n++
    }
  }
  return n
}

/** How often a line of points crosses itself. */
function selfCrossings(a: Pt[]): number {
  const side = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  let n = 0
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = i + 2; j + 1 < a.length; j++) {
      const d1 = side(a[i], a[i + 1], a[j])
      const d2 = side(a[i], a[i + 1], a[j + 1])
      const d3 = side(a[j], a[j + 1], a[i])
      const d4 = side(a[j], a[j + 1], a[i + 1])
      if (d1 * d2 < 0 && d3 * d4 < 0) n++
    }
  }
  return n
}

describe('the lines of a jigsaw', () => {
  it('draws every shared edge once, as long lines across the whole puzzle', () => {
    const made = makePuzzle(BASE)
    expect(made.across).toHaveLength(3)
    expect(made.down).toHaveLength(5)
    expect(made.piece).toEqual({ width: 25, height: 25 })
    made.across.forEach((line, i) => {
      expect(line.closed).toBe(false)
      expect(line.start).toEqual({ x: 0, y: 25 * (i + 1) })
      expect(line.segs.at(-1)!.p).toEqual({ x: 150, y: 25 * (i + 1) })
      // three curves an edge: in to the neck, round the head, and out
      expect(line.segs).toHaveLength(6 * 3)
      // it passes through every corner of the pieces on its way
      for (let c = 1; c < 6; c++) {
        const corner = line.segs[c * 3 - 1].p
        expect(corner.x).toBeCloseTo(25 * c, 9)
        expect(corner.y).toBeCloseTo(25 * (i + 1), 9)
      }
    })
    made.down.forEach((line, i) => {
      expect(line.start).toEqual({ x: 25 * (i + 1), y: 0 })
      expect(line.segs.at(-1)!.p).toEqual({ x: 25 * (i + 1), y: 100 })
      expect(line.segs).toHaveLength(4 * 3)
    })
    // the edge is the outside of the puzzle, with its corners rounded
    expect(made.edge.closed).toBe(true)
    const xs = tracePoints(made.edge).map((p) => p.x)
    const ys = tracePoints(made.edge).map((p) => p.y)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => +v.toFixed(9))).toEqual([0, 150, 0, 100])
    expect(made.radius).toBe(3)
    expect(made.warnings).toEqual([])
  })

  it('gives the same puzzle for the same seed, and another for another', () => {
    expect(makePuzzle(BASE)).toEqual(makePuzzle({ ...BASE }))
    expect(makePuzzle({ ...BASE, seed: 8 }).across).not.toEqual(makePuzzle(BASE).across)
    // the seed does not move the corners of the pieces
    expect(makePuzzle({ ...BASE, seed: 8 }).across[0].segs[2].p).toEqual(makePuzzle(BASE).across[0].segs[2].p)
  })

  it('varies the knobs from edge to edge, and makes them alike when asked to', () => {
    // the head of each knob on the first line across: where it starts, relative to the middle of its edge
    const heads = (variety: number): string[] => {
      const line = makePuzzle({ ...BASE, variety }).across[0]
      return Array.from({ length: 6 }, (_, c) => {
        const p = line.segs[c * 3].p
        return `${(p.x - 25 * c - 12.5).toFixed(3)},${Math.abs(p.y - 25).toFixed(3)}`
      })
    }
    expect(new Set(heads(1)).size).toBe(6)
    // alike: the head starts a tenth of the piece before the middle and as far out
    expect(new Set(heads(0))).toEqual(new Set(['-2.500,2.500']))
    // some knobs point one way and some the other
    const line = makePuzzle({ ...BASE, columns: 12, variety: 0 }).across[0]
    const ways = new Set(Array.from({ length: 12 }, (_, c) => Math.sign(line.segs[c * 3].p.y - 25)))
    expect(ways).toEqual(new Set([1, -1]))
  })

  it('keeps every line clear of the others: lines meet only at the corners of the pieces', () => {
    for (const style of STYLES) {
      for (const [columns, rows, width, height] of [
        [6, 4, 150, 100],
        [5, 5, 160, 110],
        [4, 6, 100, 200]
      ]) {
        for (const seed of [1, 2, 3, 4, 5, 6]) {
          const made = makePuzzle({ ...BASE, style, columns, rows, width, height, seed })
          const across = made.across.map((l) => tracePoints(l))
          const down = made.down.map((l) => tracePoints(l))
          const where = `${style} ${columns}x${rows} seed ${seed}`
          for (const a of across) for (const d of down) expect(crossings(a, d), where).toBe(1)
          for (let i = 0; i + 1 < across.length; i++) expect(crossings(across[i], across[i + 1]), where).toBe(0)
          for (let i = 0; i + 1 < down.length; i++) expect(crossings(down[i], down[i + 1]), where).toBe(0)
          for (const l of [...across, ...down]) {
            expect(selfCrossings(l), where).toBe(0)
            // and inside the puzzle, well away from the edge it does not end on
            for (const p of l) {
              expect(p.x).toBeGreaterThanOrEqual(0)
              expect(p.x).toBeLessThanOrEqual(width)
              expect(p.y).toBeGreaterThanOrEqual(0)
              expect(p.y).toBeLessThanOrEqual(height)
            }
            // and no knob comes nearer to the edge than half a piece
            const unit = Math.min(made.piece.width, made.piece.height)
            const inner = l.slice(8, -8)
            const along = across.includes(l) ? 'y' : 'x'
            const far = along === 'y' ? height : width
            for (const p of inner) expect(Math.min(p[along], far - p[along]), where).toBeGreaterThan(unit / 2)
          }
        }
      }
    }
  })

  it('makes a knob as large on a long edge as on a short one', () => {
    // pieces 40 wide and 25 high: knobs are sized by the 25
    const made = makePuzzle({ ...BASE, width: 240, variety: 0 })
    const reach = (points: Pt[], line: number, axis: 'x' | 'y'): number => Math.max(...points.map((p) => Math.abs(p[axis] - line)))
    const out = reach(tracePoints(made.across[0]), 25, 'y')
    const side = reach(tracePoints(made.down[0]), 40, 'x')
    expect(out).toBeCloseTo(side, 6)
    // about a quarter of the shorter side
    expect(out).toBeGreaterThan(5.5)
    expect(out).toBeLessThan(7)
    expect(makePuzzle({ ...BASE, style: 'chunky', variety: 0 }).neck!).toBeGreaterThan(makePuzzle({ ...BASE, variety: 0 }).neck!)
  })

  it('draws waves level at the corners of the pieces, with no knobs', () => {
    const made = makePuzzle({ ...BASE, style: 'wavy' })
    expect(made.neck).toBeNull()
    const line = made.across[0]
    expect(line.segs).toHaveLength(6 * 2)
    // level where an edge starts and ends: the control points next to a corner are on the line
    for (let c = 0; c < 6; c++) {
      expect(line.segs[c * 2].c1.y).toBe(25)
      expect(line.segs[c * 2 + 1].c2.y).toBe(25)
      expect(Math.abs(line.segs[c * 2].p.y - 25)).toBeGreaterThan(2)
    }
    expect(made.warnings.join(' ')).toMatch(/do not lock together/)
  })

  it('warns of pieces that are too small, and of necks the kerf leaves too thin', () => {
    const fine = makePuzzle(BASE)
    // a classic neck is about an eighth of the piece, less the kerf
    expect(fine.neck!).toBeGreaterThan(2.5)
    expect(fine.neck!).toBeLessThan(4)
    expect(makePuzzle({ ...BASE, kerf: 0.4 }).neck!).toBeCloseTo(fine.neck! - 0.25, 9)
    const small = makePuzzle({ ...BASE, columns: 15, rows: 10 })
    expect(small.warnings.join(' ')).toMatch(/only 10 mm on their shorter side/)
    expect(small.warnings.join(' ')).toMatch(/necks of the knobs come out about 1\.\d mm wide/)
    const long = makePuzzle({ ...BASE, columns: 3 })
    expect(long.warnings.join(' ')).toMatch(/2\.0 times as long as they are wide/)
  })

  it('says what is wrong with numbers that make no puzzle', () => {
    expect(() => makePuzzle({ ...BASE, width: 0 })).toThrow(/needs a width and a height/)
    expect(() => makePuzzle({ ...BASE, columns: 1, rows: 1 })).toThrow(/at least two pieces/)
    expect(() => makePuzzle({ ...BASE, columns: 60, rows: 40 })).toThrow(new RegExp(`more than ${MOST_PIECES} pieces`))
    expect(() => makePuzzle({ ...BASE, kerf: 3 })).toThrow(/kerf/)
    // two pieces are a puzzle: one line and the edge
    const two = makePuzzle({ ...BASE, columns: 2, rows: 1 })
    expect([two.across.length, two.down.length]).toEqual([0, 1])
    // corners are not rounded further than a third of a piece
    expect(makePuzzle({ ...BASE, radius: 50 }).radius).toBeCloseTo(25 / 3, 9)
  })
})

describe('columns and rows for a number of pieces', () => {
  it('picks pieces as near to square as it can', () => {
    expect(gridFor(200, 150, 48)).toEqual({ columns: 8, rows: 6 })
    expect(gridFor(150, 200, 48)).toEqual({ columns: 6, rows: 8 })
    expect(gridFor(300, 200, 100)).toEqual({ columns: 12, rows: 8 })
    expect(gridFor(100, 100, 9)).toEqual({ columns: 3, rows: 3 })
    expect(gridFor(297, 210, 500)).toEqual({ columns: 27, rows: 19 })
  })

  it('keeps to at least two pieces and to the most there can be', () => {
    const two = gridFor(100, 100, 0)
    expect(two.columns * two.rows).toBe(2)
    const most = gridFor(300, 200, 1e6)
    expect(most.columns * most.rows).toBeLessThanOrEqual(MOST_PIECES * 1.05)
    expect(() => makePuzzle({ ...BASE, ...gridFor(300, 200, MOST_PIECES) })).not.toThrow()
  })
})

describe('the file of a puzzle', () => {
  const made = makePuzzle(BASE)
  const picture: FlatImage = { type: 'image', href: 'data:image/png;base64,AAAA', matrix: [150, 0, 0, 100, 0, 0], opacity: 1 }

  it('gives each step of the cutting a colour of its own, in the order they are cut', () => {
    const file = puzzleFile(made, { picture: null, ordered: true })
    const groups = file.group.children as FlatGroup[]
    expect(groups.map((g) => g.id)).toEqual(['cut-across', 'cut-down', 'cut-edge'])
    expect(usesColor(groups[0], CUT_COLOR) && !usesColor(groups[0], CUT_SECOND_COLOR)).toBe(true)
    expect(usesColor(groups[1], CUT_SECOND_COLOR) && !usesColor(groups[1], CUT_COLOR)).toBe(true)
    expect(usesColor(groups[2], CUT_LAST_COLOR)).toBe(true)
    expect(new Set([CUT_COLOR, CUT_SECOND_COLOR, CUT_LAST_COLOR]).size).toBe(3)
    const paths = groups.map((g) => (g.children[0].type === 'path' ? g.children[0].subpaths.length : -1))
    expect(paths).toEqual([3, 5, 1])
    expect(file.page).toEqual({ x: -PAGE_MARGIN, y: -PAGE_MARGIN, width: 150 + 2 * PAGE_MARGIN, height: 100 + 2 * PAGE_MARGIN })
  })

  it('puts every line in the one cut colour otherwise, and the picture first', () => {
    const file = puzzleFile(made, { picture, ordered: false })
    const groups = file.group.children as FlatGroup[]
    expect(groups.map((g) => g.id)).toEqual(['engrave', 'cut'])
    expect(groups[0].children[0]).toBe(picture)
    expect(groups[1].children[0].type === 'path' && groups[1].children[0].subpaths.length).toBe(9)
    expect(usesColor(groups[1], CUT_SECOND_COLOR) || usesColor(groups[1], CUT_LAST_COLOR)).toBe(false)
    // a puzzle of one row has no lines across, and no empty layer for them
    const row = puzzleFile(makePuzzle({ ...BASE, rows: 1 }), { picture: null, ordered: true })
    expect((row.group.children as FlatGroup[]).map((g) => g.id)).toEqual(['cut-down', 'cut-edge'])
  })
})

describe('a frame or a tray', () => {
  const made = makePuzzle(BASE)

  it('draws the opening for the kerf, so that the puzzle has the room asked for', () => {
    const tray = makeTray(made, { kind: 'tray', border: 15, play: 0.5, kerf: 0.15 })
    // the puzzle comes out 0.15 smaller and the opening 0.15 larger: drawn 0.7 over, there is 0.5 on each side
    expect(tray.opening.width).toBeCloseTo(150.7, 9)
    expect(tray.opening.height).toBeCloseTo(100.7, 9)
    expect(tray.outer).toEqual({ width: 181, height: 131 })
    expect(tray.frame).toHaveLength(2)
    expect(tray.board).not.toBeNull()
    const xs = tracePoints(tray.frame[1]).map((p) => p.x)
    expect(Math.min(...xs)).toBeCloseTo((181 - 150.7) / 2, 9)
    expect(Math.max(...xs)).toBeCloseTo((181 + 150.7) / 2, 9)
    // with no room asked for, the opening comes out as large as the puzzle comes out
    expect(makeTray(made, { kind: 'frame', border: 15, play: 0, kerf: 0.15 }).opening.width).toBeCloseTo(149.7, 9)
  })

  it('saves the frame alone, or the frame and the board beside it', () => {
    const frame = trayFile(makeTray(made, { kind: 'frame', border: 10, play: 0.5, kerf: 0.15 }))
    expect((frame.group.children as FlatGroup[]).map((g) => g.id)).toEqual(['frame'])
    expect(frame.page.width).toBeCloseTo(171 + 2 * PAGE_MARGIN, 9)
    const tray = trayFile(makeTray(made, { kind: 'tray', border: 10, play: 0.5, kerf: 0.15 }))
    expect((tray.group.children as FlatGroup[]).map((g) => g.id)).toEqual(['frame', 'board'])
    expect(tray.page.width).toBeCloseTo(2 * 171 + TRAY_GAP + 2 * PAGE_MARGIN, 9)
    expect(tray.page.height).toBeCloseTo(121 + 2 * PAGE_MARGIN, 9)
    expect(usesColor(tray.group, CUT_COLOR)).toBe(true)
    // the board lies beside the frame, not on it
    const board = (tray.group.children[1] as FlatGroup).children[0]
    expect(board.type === 'path' && Math.min(...tracePoints(board.subpaths[0]).map((p) => p.x))).toBeCloseTo(171 + TRAY_GAP, 9)
  })

  it('says what is wrong with numbers that make no frame', () => {
    expect(() => makeTray(made, { kind: 'frame', border: 1, play: 0.5, kerf: 0.15 })).toThrow(/at least 3 mm wide/)
    expect(() => makeTray(made, { kind: 'frame', border: 10, play: -1, kerf: 0.15 })).toThrow(/between 0 and 10 mm/)
  })
})
