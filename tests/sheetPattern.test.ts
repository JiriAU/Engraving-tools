import { describe, expect, it } from 'vitest'
import type { Pt, Subpath } from '../src/renderer/src/core/bezier/cubic'
import { cubicsOf, evalCubic } from '../src/renderer/src/core/bezier/cubic'
import {
  FINEST,
  MAX_SHAPES,
  SHEET_PATTERN_DEFAULTS,
  SHEET_PATTERN_KINDS,
  SHEET_PATTERN_USES,
  type SheetPattern,
  type SheetPatternInput,
  type SheetPatternKind,
  makeSheetPattern,
  repeatsAcross
} from '../src/renderer/src/core/patterns'
import { noise3 } from '../src/renderer/src/core/patterns/noise'
import { cellEdges, cellsAround, clipLine, insetConvex, lineToSubpath, polygonArea, roundConvex } from '../src/renderer/src/core/patterns/polygons'
import { scaleProfile } from '../src/renderer/src/core/patterns/scale'
import { trimAtEdges } from '../src/renderer/src/core/patterns/sheet'
import { preflight, thinDetails } from '../src/renderer/src/core/preflight/preflight'
import { fitLine } from '../src/renderer/src/core/shape/fitCurves'
import { type Region, overlap, regionArea, regionOf, ringContains, strokeAll, unite } from '../src/renderer/src/core/shape/region'
import { ENGRAVE_COLOR, SCORE_COLOR } from '../src/renderer/src/core/svg/laser'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

const W = 240
const H = 120

function input(kind: SheetPatternKind, over: Partial<SheetPatternInput> = {}): SheetPatternInput {
  return { kind, width: W, height: H, output: 'fill', even: false, ...SHEET_PATTERN_DEFAULTS[kind], ...over }
}

function paths(p: SheetPattern): FlatPath[] {
  return p.group.children.filter((c): c is FlatPath => c.type === 'path')
}

function subpaths(p: SheetPattern): Subpath[] {
  return paths(p).flatMap((c) => c.subpaths)
}

/** The points the outlines pass through: where each curve starts and ends. */
function corners(p: SheetPattern): Pt[] {
  return subpaths(p).flatMap((sp) => [sp.start, ...sp.segs.map((s) => s.p)])
}

function inkOf(p: SheetPattern): Region {
  return regionOf(subpaths(p))
}

const boxes = new WeakMap<Pt[], [number, number, number, number]>()

/** Whether a place is engraved. The area is clean, so being inside an odd number of rings says so. */
function inked(ink: Region, x: number, y: number): boolean {
  let inside = false
  for (const ring of ink) {
    let box = boxes.get(ring)
    if (!box) {
      box = [Math.min(...ring.map((p) => p.x)), Math.max(...ring.map((p) => p.x)), Math.min(...ring.map((p) => p.y)), Math.max(...ring.map((p) => p.y))]
      boxes.set(ring, box)
    }
    if (x < box[0] || x > box[1] || y < box[2] || y > box[3]) continue
    if (ringContains(ring, { x, y })) inside = !inside
  }
  return inside
}

/** Where the outlines of lines to score reach an edge of the sheet, as heights in order. */
function reaches(p: SheetPattern, x: number): number[] {
  const ys: number[] = []
  for (const sp of subpaths(p)) {
    if (sp.closed) continue
    for (const end of [sp.start, sp.segs[sp.segs.length - 1].p]) if (Math.abs(end.x - x) < 1e-6) ys.push(end.y)
  }
  return ys.sort((a, b) => a - b)
}

function length(sp: Subpath): number {
  let total = 0
  for (const c of cubicsOf(sp)) {
    let before = c[0]
    for (let i = 1; i <= 16; i++) {
      const p = evalCubic(c, i / 16)
      total += Math.hypot(p.x - before.x, p.y - before.y)
      before = p
    }
  }
  return total
}

const square = (x: number, y: number, side: number): Pt[] => [
  { x, y },
  { x: x + side, y },
  { x: x + side, y: y + side },
  { x, y: y + side }
]

describe('how a wrap changes size down the tumbler', () => {
  it('is as drawn everywhere when nothing is known about a tumbler', () => {
    const flat = scaleProfile(100)
    expect(flat.flat).toBe(true)
    expect(flat.at(37)).toBe(1)
    expect(flat.down(37)).toBe(37)
    expect(scaleProfile(100, () => 1).flat).toBe(true)
  })

  it('reads the size at any height and adds up the way down', () => {
    // twice as large at the top, as drawn at the bottom
    const s = scaleProfile(100, (y) => 2 - y / 100)
    expect(s.flat).toBe(false)
    expect(s.at(0)).toBeCloseTo(2, 6)
    expect(s.at(50)).toBeCloseTo(1.5, 6)
    expect(s.at(100)).toBeCloseTo(1, 6)
    // 100 mm of drawing at an average of one and a half times its size
    expect(s.down(100)).toBeCloseTo(150, 6)
    expect(s.down(50)).toBeCloseTo(87.5, 6)
  })

  it('carries on past the ends at the size it has there, and shrugs off nonsense', () => {
    const s = scaleProfile(100, (y) => 2 - y / 100)
    expect(s.at(-20)).toBeCloseTo(2, 6)
    expect(s.down(-10)).toBeCloseTo(-20, 6)
    expect(s.down(110)).toBeCloseTo(160, 6)
    const odd = scaleProfile(100, (y) => (y < 50 ? Number.NaN : 1.5))
    expect(odd.at(10)).toBe(1)
    expect(odd.at(90)).toBeCloseTo(1.5, 6)
  })
})

describe('the geometry patterns are built from', () => {
  it('fits a repeat a whole number of times across, and at least once', () => {
    expect(repeatsAcross(240, 10)).toBe(24)
    expect(repeatsAcross(240, 11)).toBe(22)
    expect(repeatsAcross(240, 1000)).toBe(1)
    expect(repeatsAcross(240, 0)).toBeGreaterThan(0)
  })

  it('moves the sides of a cell inward, whichever way its outline runs', () => {
    const inner = insetConvex(square(0, 0, 10), 2)
    expect(inner).not.toBeNull()
    expect(Math.abs(polygonArea(inner as Pt[]))).toBeCloseTo(36, 6)
    const backwards = insetConvex(square(0, 0, 10).reverse(), 2)
    expect(Math.abs(polygonArea(backwards as Pt[]))).toBeCloseTo(36, 6)
    expect(insetConvex(square(0, 0, 10), 5)).toBeNull()
    expect(insetConvex(square(0, 0, 10), 0)).toHaveLength(4)
  })

  it('loses the short sides of a cell that is shrunk past them', () => {
    // a long box with its two right corners cut off a little
    const cell = [
      { x: 0, y: 0 },
      { x: 19, y: 0 },
      { x: 20, y: 1 },
      { x: 20, y: 9 },
      { x: 19, y: 10 },
      { x: 0, y: 10 }
    ]
    const inner = insetConvex(cell, 3) as Pt[]
    expect(inner.length).toBeLessThan(6)
    for (const p of inner) {
      expect(p.x).toBeGreaterThan(3 - 1e-9)
      expect(p.x).toBeLessThan(17 + 1e-9)
    }
  })

  it('rounds a regular hexagon into a circle when the corners are as round as they go', () => {
    const hex = Array.from({ length: 6 }, (_, k) => ({ x: 10 * Math.cos((k * Math.PI) / 3), y: 10 * Math.sin((k * Math.PI) / 3) }))
    const inRadius = 10 * Math.cos(Math.PI / 6)
    const round = roundConvex(hex, 1)
    expect(round.length).toBeGreaterThan(24)
    for (const p of round) expect(Math.hypot(p.x, p.y)).toBeCloseTo(inRadius, 1)
    expect(roundConvex(hex, 0)).toBe(hex)
    // half round: the corners are cut, the middles of the sides stay where they were
    const half = roundConvex(hex, 0.5)
    expect(Math.max(...half.map((p) => Math.hypot(p.x, p.y)))).toBeLessThan(10)
    expect(Math.abs(polygonArea(half))).toBeGreaterThan(Math.PI * inRadius * inRadius)
  })

  it('cuts a line to the sheet and keeps the parts inside', () => {
    const sheet = { x: 0, y: 0, width: 10, height: 10 }
    const across = clipLine({ points: [{ x: -5, y: 5 }, { x: 15, y: 5 }], closed: false, smooth: false }, sheet)
    expect(across).toHaveLength(1)
    expect(across[0].points).toEqual([{ x: 0, y: 5 }, { x: 10, y: 5 }])
    // in, out and in again makes two parts
    const zigzag = clipLine({ points: [{ x: 2, y: 5 }, { x: 5, y: -5 }, { x: 8, y: 5 }], closed: false, smooth: false }, sheet)
    expect(zigzag).toHaveLength(2)
    expect(zigzag[0].points[0]).toEqual({ x: 2, y: 5 })
    expect(zigzag[1].points[1]).toEqual({ x: 8, y: 5 })
    expect(clipLine({ points: [{ x: -5, y: -5 }, { x: -1, y: 20 }], closed: false, smooth: false }, sheet)).toHaveLength(0)
    const inside = { points: [{ x: 1, y: 1 }, { x: 9, y: 9 }], closed: false, smooth: false }
    expect(clipLine(inside, sheet)).toEqual([inside])
  })

  it('opens a closed line where it leaves the sheet, in one part', () => {
    const sheet = { x: 0, y: 0, width: 10, height: 10 }
    // a square that starts inside and pokes out over the right edge
    const parts = clipLine({ points: [{ x: 5, y: 2 }, { x: 15, y: 2 }, { x: 15, y: 8 }, { x: 5, y: 8 }], closed: true, smooth: false }, sheet)
    expect(parts).toHaveLength(1)
    expect(parts[0].closed).toBe(false)
    expect(parts[0].points).toEqual([{ x: 10, y: 8 }, { x: 5, y: 8 }, { x: 5, y: 2 }, { x: 10, y: 2 }])
  })

  it('draws a side that two cells share once, and joins sides into long lines', () => {
    const lines = cellEdges([square(0, 0, 10), square(10, 0, 10)])
    const sides = lines.reduce((n, l) => n + l.points.length - (l.closed ? 0 : 1), 0)
    expect(sides).toBe(7)
    expect(lines.length).toBeLessThan(4)
    // the same cell twice adds nothing
    expect(cellEdges([square(0, 0, 10), square(0, 0, 10)])).toHaveLength(1)
    expect(cellEdges([square(0, 0, 10)])[0].closed).toBe(true)
  })

  it('gives each scattered point the ground nearest to it, round the back as well', () => {
    const sites = []
    for (let row = 0; row < 6; row++) for (let i = 0; i < 4; i++) sites.push({ x: 5 + i * 10 + (row % 2) * 3, y: 5 + row * 10, pitch: 10 })
    const cells = cellsAround(sites, 40)
    expect(cells).toHaveLength(sites.length)
    // the inner rows are closed in on all sides: their cells share out the ground exactly
    const inner = cells.filter((_, i) => Math.floor(i / 4) >= 1 && Math.floor(i / 4) <= 4)
    expect(inner.reduce((a, c) => a + Math.abs(polygonArea(c)), 0)).toBeCloseTo(40 * 40, 6)
    // the last point of a shifted row sits near the right edge: its cell reaches over it, as far as the first point's cell lets it
    const last = cells[7]
    expect(Math.max(...last.map((p) => p.x))).toBeGreaterThan(40)
    expect(Math.max(...last.map((p) => p.x))).toBeLessThan(45)
    expect(Math.min(...cells[4].map((p) => p.x))).toBeCloseTo(Math.max(...last.map((p) => p.x)) - 40, 6)
  })

  it('follows a smooth line with a few curves', () => {
    const points = Array.from({ length: 201 }, (_, i) => ({ x: i / 2, y: 10 * Math.sin(i / 20) }))
    const sp = fitLine(points)
    expect(sp.closed).toBe(false)
    expect(sp.segs.length).toBeLessThan(40)
    expect(sp.start).toEqual(points[0])
    expect(sp.segs[sp.segs.length - 1].p).toEqual(points[200])
    // every curve stays on the line
    for (const c of cubicsOf(sp)) {
      for (const t of [0.25, 0.5, 0.75]) {
        const p = evalCubic(c, t)
        expect(Math.abs(p.y - 10 * Math.sin(p.x / 10))).toBeLessThan(0.05)
      }
    }
    expect(fitLine([{ x: 0, y: 0 }, { x: 5, y: 5 }]).segs).toHaveLength(1)
    const straight = lineToSubpath({ points, closed: false, smooth: false })
    expect(straight.segs).toHaveLength(200)
    expect(lineToSubpath({ points, closed: false, smooth: true }).segs.length).toBeLessThan(40)
  })

  it('draws many lines of one thickness as one area', () => {
    const cross = strokeAll(
      [
        [{ x: 0, y: 5 }, { x: 10, y: 5 }],
        [{ x: 5, y: 0 }, { x: 5, y: 10 }]
      ],
      false,
      1
    )
    // two lines 10 long and 1 thick with round ends, less the square they share; the ends are many-sided, a shade under round
    expect(regionArea(cross)).toBeLessThan(2 * (10 + Math.PI / 4) - 1 + 1e-6)
    expect(regionArea(cross)).toBeGreaterThan(2 * (10 + Math.PI / 4) - 1 - 0.1)
    expect(strokeAll([], false, 1)).toEqual([])
    expect(strokeAll([[{ x: 0, y: 0 }, { x: 1, y: 0 }]], false, 0)).toEqual([])
    // a zigzag keeps its point with pointed corners and loses it with round ones
    const zigzag = [[{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]]
    const top = (r: Region): number => Math.max(...r.flat().map((p) => p.y))
    expect(top(strokeAll(zigzag, false, 2, 'pointed'))).toBeCloseTo(10 + Math.SQRT2, 2)
    expect(top(strokeAll(zigzag, false, 2, 'round'))).toBeCloseTo(11, 2)
  })

  it('makes smooth hills that are the same every time', () => {
    expect(noise3(1, 3, -2, 7)).toBeCloseTo(0, 12)
    const a = noise3(5, 1.3, 2.7, 0.4)
    expect(noise3(5, 1.3, 2.7, 0.4)).toBe(a)
    expect(noise3(6, 1.3, 2.7, 0.4)).not.toBe(a)
    expect(Math.abs(noise3(5, 1.301, 2.7, 0.4) - a)).toBeLessThan(0.01)
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < 2000; i++) {
      const v = noise3(9, i * 0.137, i * 0.071 + 3, i * 0.043)
      low = Math.min(low, v)
      high = Math.max(high, v)
    }
    expect(low).toBeLessThan(-0.4)
    expect(high).toBeGreaterThan(0.4)
    expect(low).toBeGreaterThan(-1.2)
    expect(high).toBeLessThan(1.2)
  })
})

describe('every kind of pattern', () => {
  for (const kind of SHEET_PATTERN_KINDS) {
    describe(kind, () => {
      const made = makeSheetPattern(input(kind))
      const ink = inkOf(made)

      it('is one filled shape that stays on the sheet', () => {
        expect(made.bounds).toEqual({ x: 0, y: 0, width: W, height: H })
        const p = paths(made)
        expect(p).toHaveLength(1)
        expect(p[0].style.fill).toBe(ENGRAVE_COLOR)
        expect(p[0].style.stroke).toBeNull()
        for (const c of corners(made)) {
          expect(c.x).toBeGreaterThan(-1e-6)
          expect(c.x).toBeLessThan(W + 1e-6)
          expect(c.y).toBeGreaterThan(-1e-6)
          expect(c.y).toBeLessThan(H + 1e-6)
        }
        expect(made.coverage).toBeGreaterThan(0.02)
        expect(made.coverage).toBeLessThan(0.6)
        expect(regionArea(ink) / (W * H)).toBeCloseTo(made.coverage, 2)
        expect(made.count).toBeGreaterThan(0)
      })

      it('carries on at the right edge where it stops at the left', () => {
        // just inside each edge the same heights are engraved
        let differ = 0
        const steps = 1200
        for (let i = 0; i < steps; i++) {
          const y = ((i + 0.5) * H) / steps
          if (inked(ink, 0.002, y) !== inked(ink, W - 0.002, y)) differ++
        }
        expect(differ).toBeLessThanOrEqual(steps / 200)
      })

      it('is the same pattern with the join moved to the middle', () => {
        const moved = inkOf(makeSheetPattern(input(kind, { shift: W / 2 })))
        let differ = 0
        let count = 0
        for (let ix = 0; ix < 60; ix++) {
          for (let iy = 0; iy < 30; iy++) {
            const x = ((ix + 0.37) * W) / 60
            const y = ((iy + 0.41) * H) / 30
            count++
            if (inked(ink, x, y) !== inked(moved, (x + W / 2) % W, y)) differ++
          }
        }
        expect(differ).toBeLessThanOrEqual(count / 100)
        expect(regionArea(moved)).toBeCloseTo(regionArea(ink), -1)
      })

      it('swaps what is engraved and what is left when turned inside out', () => {
        const inverse = makeSheetPattern(input(kind, { invert: true }))
        // the two are fitted with curves separately, so their edges may cross by a hair
        expect(regionArea(overlap(inkOf(inverse), ink)) / (W * H)).toBeLessThan(0.005)
        if (SHEET_PATTERN_DEFAULTS[kind].whole) {
          // whole cells only: the strips along the top and bottom belong to neither
          expect(inverse.coverage).toBeLessThan(1 - made.coverage)
          expect(inverse.coverage).toBeGreaterThan(0.6)
          const cut = makeSheetPattern(input(kind, { whole: false }))
          expect(makeSheetPattern(input(kind, { whole: false, invert: true })).coverage).toBeCloseTo(1 - cut.coverage, 3)
        } else {
          expect(inverse.coverage).toBeCloseTo(1 - made.coverage, 3)
        }
      })

      it('comes as plain lines to score, ending at the same heights on both edges', () => {
        const lines = makeSheetPattern(input(kind, { output: 'lines' }))
        const p = paths(lines)
        expect(p).toHaveLength(1)
        expect(p[0].style.fill).toBeNull()
        expect(p[0].style.stroke).toBe(SCORE_COLOR)
        expect(lines.coverage).toBe(0)
        for (const c of corners(lines)) {
          expect(c.x).toBeGreaterThan(-1e-6)
          expect(c.x).toBeLessThan(W + 1e-6)
          expect(c.y).toBeGreaterThan(-1e-6)
          expect(c.y).toBeLessThan(H + 1e-6)
        }
        const left = reaches(lines, 0)
        const right = reaches(lines, W)
        expect(right).toHaveLength(left.length)
        left.forEach((y, i) => expect(right[i]).toBeCloseTo(y, 6))
        // no line runs along the join, where it would be scored twice
        for (const sp of subpaths(lines)) {
          const xs = cubicsOf(sp).flatMap((c) => [c[0].x, evalCubic(c, 0.5).x, c[3].x])
          expect(xs.every((x) => x < 1e-6) || xs.every((x) => x > W - 1e-6)).toBe(false)
        }
      })

      it('thins out toward the end it fades to', () => {
        const half = (p: SheetPattern, top: boolean): number =>
          regionArea(
            overlap(inkOf(p), [
              [
                { x: 0, y: top ? 0 : H / 2 },
                { x: W, y: top ? 0 : H / 2 },
                { x: W, y: top ? H / 2 : H },
                { x: 0, y: top ? H / 2 : H }
              ]
            ])
          )
        const down = makeSheetPattern(input(kind, { fade: 0.8, fadeToward: 'bottom' }))
        expect(half(down, true)).toBeGreaterThan(half(down, false) * 1.5)
        expect(down.thinnest).toBeLessThan(down.thickest * 0.4)
        const up = makeSheetPattern(input(kind, { fade: 0.8, fadeToward: 'top' }))
        expect(half(up, false)).toBeGreaterThan(half(up, true) * 1.5)
      })

      it('is the same every time, and says how often it repeats', () => {
        const again = makeSheetPattern(input(kind))
        expect(subpaths(again)).toEqual(subpaths(made))
        if (SHEET_PATTERN_USES[kind].strict && !(SHEET_PATTERN_DEFAULTS[kind].variety > 0)) {
          expect(made.repeats).toBe(repeatsAcross(W, SHEET_PATTERN_DEFAULTS[kind].size))
          expect(made.repeatWidth).toBeCloseTo(W / made.repeats, 9)
          // one repeat further on the same places are engraved
          let differ = 0
          for (let i = 0; i < 400; i++) {
            const x = 1 + ((i * 37) % 100) * 0.9
            const y = 1 + ((i * 53) % 110)
            if (inked(ink, x, y) !== inked(ink, x + made.repeatWidth, y)) differ++
          }
          expect(differ).toBeLessThanOrEqual(4)
        }
      })
    })
  }
})

describe('honeycomb', () => {
  // six columns of 10 mm, and a height that holds the rows a whole number of times
  const a = 10
  const tall = 4 * Math.sqrt(3) * a
  const comb = (over: Partial<SheetPatternInput> = {}): SheetPatternInput => input('honeycomb', { width: 60, height: tall, size: a, line: 1, whole: false, ...over })

  it('has walls of the thickness asked for', () => {
    const made = makeSheetPattern(comb())
    expect(made.repeats).toBe(6)
    // each cell keeps the part of its hexagon that is not wall
    expect(made.coverage).toBeCloseTo(1 - 0.9 * 0.9, 3)
    expect(made.thinnest).toBeCloseTo(1, 9)
    expect(made.thickest).toBeCloseTo(1, 9)
  })

  it('scores every wall once', () => {
    const made = makeSheetPattern(comb({ output: 'lines' }))
    const total = subpaths(made).reduce((n, sp) => n + length(sp), 0)
    // a honeycomb has 2 / a of wall for every unit of area
    expect(total).toBeCloseTo((2 * 60 * tall) / a, 3)
  })

  it('rounds its cells, which leaves more wall in the corners', () => {
    const sharp = makeSheetPattern(comb())
    const round = makeSheetPattern(comb({ round: 1 }))
    expect(round.coverage).toBeGreaterThan(sharp.coverage)
    // circles 9 across in hexagons 10 across
    expect(round.coverage).toBeCloseTo(1 - (Math.PI * 4.5 * 4.5) / ((Math.sqrt(3) / 2) * 100), 2)
  })

  it('ends in whole cells when asked, and is cut straight when not', () => {
    const ends = (p: SheetPattern): number => subpaths(p).filter((sp) => !sp.closed).flatMap((sp) => [sp.start, sp.segs[sp.segs.length - 1].p]).filter((q) => q.y < 1e-6 || q.y > 75 - 1e-6).length
    const cut = makeSheetPattern(comb({ height: 75, output: 'lines' }))
    const whole = makeSheetPattern(comb({ height: 75, output: 'lines', whole: true }))
    // cut straight, walls end on the top and bottom edges; whole cells leave none that do
    expect(ends(cut)).toBeGreaterThan(10)
    expect(ends(whole)).toBe(0)
    expect(whole.count).toBeLessThan(cut.count)
    // 75 mm holds seven rows of whole cells, six cells to a row
    expect(whole.count).toBe(42)

    // engraved, the outermost cells keep a wall of full thickness all round, clear of the edges
    const filled = makeSheetPattern(comb({ height: 75, whole: true }))
    const ys = corners(filled).map((q) => q.y)
    expect(Math.min(...ys)).toBeGreaterThan(-1e-6)
    expect(Math.max(...ys)).toBeLessThan(75 + 1e-6)
    const holes = inkOf(filled).filter((r) => polygonArea(r) < 0)
    // one cell in each of the seven rows lies across the join, and is open to the edge there
    expect(holes).toHaveLength(35)
    for (const hole of holes) expect(Math.abs(polygonArea(hole))).toBeCloseTo((Math.sqrt(3) / 2) * 81, 1)
    expect(filled.coverage).toBeGreaterThan(0.15)
    expect(filled.coverage).toBeLessThan(0.25)
    // turned inside out, only the whole cells are engraved
    const inverse = makeSheetPattern(comb({ height: 75, whole: true, invert: true }))
    expect(inverse.coverage).toBeCloseTo((42 * (Math.sqrt(3) / 2) * 81) / (60 * 75), 3)
  })

  it('takes the nearest whole number of cells when the size does not fit', () => {
    expect(makeSheetPattern(comb({ size: 11 })).repeats).toBe(5)
    expect(makeSheetPattern(comb({ size: 11 })).repeatWidth).toBeCloseTo(12, 9)
    expect(makeSheetPattern(comb({ size: 500 })).repeats).toBe(1)
  })
})

describe('rows of lines', () => {
  it('keeps waves and zigzags inside the sheet, evenly spaced', () => {
    for (const kind of ['waves', 'chevrons'] as const) {
      const made = makeSheetPattern(input(kind, { output: 'lines', gap: 10, rise: 6, line: 1 }))
      const ys = corners(made).map((p) => p.y)
      expect(Math.min(...ys)).toBeGreaterThan(0.4)
      expect(Math.max(...ys)).toBeLessThan(H - 0.4)
      expect(made.count).toBe(kind === 'waves' ? 12 : 12)
      expect(subpaths(made)).toHaveLength(made.count)
    }
  })

  it('makes each wave as tall as asked', () => {
    const made = makeSheetPattern(input('waves', { output: 'lines', gap: 200, rise: 20 }))
    expect(made.count).toBe(1)
    let low = Infinity
    let high = -Infinity
    for (const c of cubicsOf(subpaths(made)[0])) {
      for (let i = 0; i <= 8; i++) {
        const y = evalCubic(c, i / 8).y
        low = Math.min(low, y)
        high = Math.max(high, y)
      }
    }
    expect(high - low).toBeCloseTo(20, 1)
    expect((high + low) / 2).toBeCloseTo(H / 2, 1)
  })

  it('weaves the asked number of lines into each guilloche band', () => {
    const made = makeSheetPattern(input('guilloche', { output: 'lines', strands: 5, gap: 500 }))
    expect(made.count).toBe(5)
    expect(subpaths(made)).toHaveLength(5)
    // with no swelling the band repeats with every wave
    expect(makeSheetPattern(input('guilloche', { variety: 0, size: 40 })).repeats).toBe(6)
    expect(makeSheetPattern(input('guilloche', { variety: 0.5, size: 40 })).repeats).toBe(2)
  })

  it('lets a row fade out whole', () => {
    const made = makeSheetPattern(input('waves', { fade: 1, gap: 10, rise: 8, line: 0.6 }))
    // every piece left is a whole line across the sheet, not a dash
    for (const ring of inkOf(made).filter((r) => polygonArea(r) > 0)) {
      const xs = ring.map((p) => p.x)
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(W - 1e-6)
    }
    expect(made.thinnest).toBeGreaterThanOrEqual(FINEST - 1e-9)
  })

  it('changes irregular waves with the seed, and regular ones not at all', () => {
    const regular = (seed: number): Subpath[] => subpaths(makeSheetPattern(input('waves', { seed })))
    expect(regular(2)).toEqual(regular(1))
    const loose = (seed: number): SheetPattern => makeSheetPattern(input('waves', { seed, variety: 0.7 }))
    expect(subpaths(loose(2))).not.toEqual(subpaths(loose(1)))
    expect(subpaths(loose(1))).toEqual(subpaths(loose(1)))
    expect(loose(1).repeats).toBe(0)
  })
})

describe('cells, dots and contour lines', () => {
  it('changes with the seed', () => {
    for (const kind of ['cells', 'contours'] as const) {
      const a = makeSheetPattern(input(kind, { seed: 1 }))
      const b = makeSheetPattern(input(kind, { seed: 2 }))
      expect(subpaths(b)).not.toEqual(subpaths(a))
      expect(a.repeats).toBe(0)
    }
  })

  it('makes regular cells and dots when nothing is left to chance', () => {
    const cells = makeSheetPattern(input('cells', { variety: 0, size: 10 }))
    expect(cells.repeats).toBe(24)
    const dots = makeSheetPattern(input('dots', { variety: 0, size: 4, line: 2, fade: 0 }))
    expect(dots.repeats).toBe(60)
    expect(dots.thinnest).toBeCloseTo(2, 9)
    // every dot is whole: full circles, none cut by the top or the bottom (many-sided, so a shade under round)
    const whole = (dots.count * Math.PI) / (W * H)
    expect(dots.coverage).toBeLessThan(whole)
    expect(dots.coverage).toBeGreaterThan(whole * 0.97)
    expect(dots.count).toBe(60 * 34)
  })

  it('keeps dots clear of the top and bottom edges, and whole across the join', () => {
    const made = makeSheetPattern(input('dots', { output: 'lines', size: 6, line: 5, fade: 0, variety: 1 }))
    const closed = subpaths(made).filter((sp) => sp.closed)
    const open = subpaths(made).filter((sp) => !sp.closed)
    expect(closed.length).toBeGreaterThan(100)
    for (const sp of closed) expect(sp.segs).toHaveLength(4)
    // dots shaken loose reach over the join: each is cut in two parts that end on the edges at the same heights
    expect(open.length).toBeGreaterThan(0)
    expect(reaches(made, W)).toHaveLength(reaches(made, 0).length)
    for (const p of corners(made)) {
      expect(p.y).toBeGreaterThan(-1e-6)
      expect(p.y).toBeLessThan(H + 1e-6)
    }
  })

  it('leaves no slivers where the edges cut through dots and lines', () => {
    const thinnestAtEdge = (p: SheetPattern): number => {
      let least = Infinity
      for (const ring of inkOf(p)) {
        if (polygonArea(ring) <= 0) continue
        const xs = ring.map((q) => q.x)
        const ys = ring.map((q) => q.y)
        const atEdge = Math.min(...xs) < 1e-6 || Math.max(...xs) > W - 1e-6 || Math.min(...ys) < 1e-6 || Math.max(...ys) > H - 1e-6
        if (atEdge) least = Math.min(least, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
      }
      return least
    }
    // regular dots: the join goes through the middle of a dot, or half-way between two
    const regular = makeSheetPattern(input('dots', { size: 3, line: 2.4, fade: 0.85 }))
    expect(thinnestAtEdge(regular)).toBeGreaterThan(0.15)
    // dots shaken loose, and contour lines that graze an edge
    for (const seed of [1, 2, 3]) {
      expect(thinnestAtEdge(makeSheetPattern(input('dots', { size: 3, line: 2.4, fade: 0.5, variety: 1, seed })))).toBeGreaterThan(0.1)
      expect(thinnestAtEdge(makeSheetPattern(input('contours', { seed })))).toBeGreaterThan(0.1)
    }
  })

  it('grades the dots from full size to small', () => {
    const made = makeSheetPattern(input('dots', { size: 4, line: 3, fade: 0.9 }))
    expect(made.thickest).toBeGreaterThan(2.8)
    expect(made.thinnest).toBeLessThan(0.5)
    const none = makeSheetPattern(input('dots', { size: 4, line: 3, fade: 1 }))
    expect(none.thinnest).toBeGreaterThanOrEqual(FINEST - 1e-9)
  })

  it('leaves out the hilltops too small to show as a ring', () => {
    // every closed line that is drawn is a ring one can see into: a third of the way to the next line across, at least
    for (const seed of [1, 2, 3]) {
      const made = makeSheetPattern(input('contours', { output: 'lines', gap: 4, seed }))
      const rings = subpaths(made).filter((sp) => sp.closed)
      expect(rings.length).toBeGreaterThan(5)
      for (const ring of rings) {
        const points = [ring.start, ...ring.segs.map((seg) => seg.p)]
        let least = Infinity
        for (let turn = 0; turn < 6; turn++) {
          const across = points.map((p) => p.x * Math.cos((Math.PI * turn) / 6) + p.y * Math.sin((Math.PI * turn) / 6))
          least = Math.min(least, Math.max(...across) - Math.min(...across))
        }
        // (the curve drawn through the points may cut their corners a little)
        expect(least).toBeGreaterThan(0.3 * 4 - 0.3)
      }
    }
  })

  it('puts contour lines about as far apart as asked', () => {
    const made = makeSheetPattern(input('contours', { output: 'lines', gap: 6, size: 30 }))
    const total = subpaths(made).reduce((n, sp) => n + length(sp), 0)
    // lines a set distance apart have one unit of length for every unit of area times that distance
    const apart = (W * H) / total
    expect(apart).toBeGreaterThan(6 * 0.6)
    expect(apart).toBeLessThan(6 * 1.6)
    const closer = makeSheetPattern(input('contours', { output: 'lines', gap: 3, size: 30 }))
    expect(subpaths(closer).reduce((n, sp) => n + length(sp), 0)).toBeGreaterThan(total * 1.5)
  })
})

describe('drawing for a tumbler', () => {
  // a wrap that comes out a fifth larger at the top and a fifth smaller at the bottom
  const scaleAt = (y: number): number => 1.2 - (0.4 * y) / H

  it('leaves the drawing alone until asked to even it out', () => {
    for (const kind of SHEET_PATTERN_KINDS) {
      expect(subpaths(makeSheetPattern(input(kind, { scaleAt })))).toEqual(subpaths(makeSheetPattern(input(kind))))
    }
  })

  it('draws lines thicker where the wrap makes them smaller', () => {
    for (const kind of ['honeycomb', 'scales', 'waves', 'chevrons', 'guilloche', 'contours', 'cells'] as const) {
      const made = makeSheetPattern(input(kind, { scaleAt, even: true, line: 1 }))
      // 1 mm on the tumbler is drawn 1 / 1.2 at the top and 1 / 0.8 at the bottom
      expect(made.thinnest).toBeGreaterThan(1 / 1.2 - 0.03)
      expect(made.thinnest).toBeLessThan(1 / 1.2 + 0.12)
      expect(made.thickest).toBeLessThan(1 / 0.8 + 0.03)
      expect(made.thickest).toBeGreaterThan(1 / 0.8 - 0.12)
    }
  })

  it('keeps the repeat of a strict pattern, and only the thickness changes', () => {
    const plain = makeSheetPattern(input('honeycomb', { output: 'lines' }))
    const even = makeSheetPattern(input('honeycomb', { output: 'lines', scaleAt, even: true }))
    expect(subpaths(even)).toEqual(subpaths(plain))
    expect(makeSheetPattern(input('honeycomb', { scaleAt, even: true })).repeats).toBe(24)
  })

  it('draws cells and dots larger toward the narrow end, so they come out one size', () => {
    const count = (p: SheetPattern, from: number, to: number): number =>
      subpaths(p).filter((sp) => {
        const ys = [sp.start, ...sp.segs.map((s) => s.p)].map((q) => q.y)
        const middle = (Math.min(...ys) + Math.max(...ys)) / 2
        return sp.closed && middle >= from && middle < to
      }).length
    const dots = makeSheetPattern(input('dots', { output: 'lines', scaleAt, even: true, size: 4, line: 2, fade: 0 }))
    // rows at the top hold 1.2 / 0.8 times the dots of rows at the bottom, and are that much closer together
    const top = count(dots, 0, H / 4)
    const bottom = count(dots, (3 * H) / 4, H)
    expect(top / bottom).toBeGreaterThan(1.6)
    expect(top / bottom).toBeLessThan(2.3)
    expect(dots.repeats).toBe(0)
    // each dot is drawn larger at the bottom by as much as the wrap makes it smaller
    expect(dots.thickest / dots.thinnest).toBeGreaterThan(1.35)
    expect(dots.thickest / dots.thinnest).toBeLessThan(1.5)

    const cells = makeSheetPattern(input('cells', { scaleAt, even: true, invert: true, size: 8, line: 1, whole: false }))
    const pieces = inkOf(cells).filter((r) => polygonArea(r) > 0)
    const middleOf = (r: Pt[]): number => r.reduce((s, p) => s + p.y, 0) / r.length
    const upper = pieces.filter((r) => middleOf(r) < H / 4).length
    const lower = pieces.filter((r) => middleOf(r) > (3 * H) / 4).length
    expect(upper / lower).toBeGreaterThan(1.5)
  })

  it('still joins up at the edges', () => {
    for (const kind of ['cells', 'dots', 'contours'] as const) {
      const ink = inkOf(makeSheetPattern(input(kind, { scaleAt, even: true })))
      let differ = 0
      for (let i = 0; i < 1200; i++) {
        const y = ((i + 0.5) * H) / 1200
        if (inked(ink, 0.002, y) !== inked(ink, W - 0.002, y)) differ++
      }
      expect(differ).toBeLessThanOrEqual(6)
    }
  })
})

describe('where the top and the bottom of the sheet cut the pattern', () => {
  const sheet = { x: 0, y: 0, width: 100, height: 100 }
  const sheetRing: Region = [
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 }
    ]
  ]
  const line = (from: Pt, to: Pt, thick: number): Region => overlap(strokeAll([[from, to]], false, thick, 'round', false), sheetRing)

  it('takes away the long point of a line that leaves the sheet at a flat angle', () => {
    // 0.4 thick, leaving through the bottom edge at about three degrees: a point some 7 mm long
    const cut = line({ x: 10, y: 97.6 }, { x: 90, y: 102.4 }, 0.4)
    expect(thinDetails(cut, 0.1)).toHaveLength(1)
    const trimmed = trimAtEdges(cut, sheet, () => 0.16)
    expect(thinDetails(trimmed, 0.1)).toHaveLength(0)
    // only the point went: about 0.16 high and 2.7 long
    const lost = regionArea(cut) - regionArea(trimmed)
    expect(lost).toBeGreaterThan(0.1)
    expect(lost).toBeLessThan(0.35)
    expect(trimmed).toHaveLength(1)
    // and the same at the top edge
    const above = line({ x: 10, y: 2.4 }, { x: 90, y: -2.4 }, 0.4)
    expect(thinDetails(above, 0.1)).toHaveLength(1)
    expect(thinDetails(trimAtEdges(above, sheet, () => 0.16), 0.1)).toHaveLength(0)
  })

  it('takes away the sliver of a line that only just reaches over the edge', () => {
    const sliver: Region = [
      [
        { x: 20, y: 99.92 },
        { x: 25, y: 99.92 },
        { x: 25, y: 100 },
        { x: 20, y: 100 }
      ]
    ]
    expect(trimAtEdges(sliver, sheet, () => 0.16)).toHaveLength(0)
  })

  it('leaves alone what leaves the sheet squarely, and a fine line that is meant to be fine', () => {
    const square = line({ x: 50, y: 60 }, { x: 52, y: 104 }, 0.4)
    expect(trimAtEdges(square, sheet, () => 0.16)).toBe(square)
    // a hairline of its own is not something the edge made
    const hair = line({ x: 50, y: 60 }, { x: 50, y: 104 }, 0.1)
    expect(trimAtEdges(hair, sheet, () => 0.16)).toBe(hair)
    // and nothing is looked for where the lines have faded away
    const flat = line({ x: 10, y: 97.6 }, { x: 90, y: 102.4 }, 0.4)
    expect(trimAtEdges(flat, sheet, () => 0)).toBe(flat)
  })

  it('takes a line that the join cuts as going on at the other side', () => {
    // one flat line through the bottom edge, right where the join is
    const one = strokeAll([[{ x: -40, y: 97.6 }, { x: 40, y: 102.4 }]], false, 0.4, 'round', false)
    const moved = one.map((ring) => ring.map((p) => ({ x: p.x + 100, y: p.y })))
    const cut = overlap([...one, ...moved], sheetRing)
    const trimmed = trimAtEdges(cut, sheet, () => 0.16)
    // its point lies partly at the left edge and partly at the right one, and goes at both
    expect(regionArea(cut) - regionArea(trimmed)).toBeGreaterThan(0.1)
    // put side by side as they are on the tumbler, the two halves have no thin part between them
    const beside = unite(trimmed, trimmed.map((ring) => ring.map((p) => ({ x: p.x + 100, y: p.y }))))
    expect(thinDetails(overlap(beside, [[{ x: 50, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 100 }, { x: 50, y: 100 }]]), 0.1)).toHaveLength(0)
  })

  it('leaves no part too thin to engrave at an edge, whatever the pattern', () => {
    const size = { width: 120, height: 60 }
    for (const kind of SHEET_PATTERN_KINDS) {
      for (const seed of kind === 'contours' ? [1, 2, 3, 4, 5] : [1]) {
        const made = makeSheetPattern(input(kind, { ...size, seed, whole: false }))
        const found = preflight(made.group, { minLine: 0.1, dpi: 254, wrapWidth: size.width }).findings.filter((f) => f.kind === 'thin')
        expect(found, `${kind} ${seed}`).toEqual([])
      }
    }
  })
})

describe('what cannot be made', () => {
  it('refuses a sheet without a size', () => {
    expect(() => makeSheetPattern(input('honeycomb', { width: 0 }))).toThrow(/width and a height/)
    expect(() => makeSheetPattern(input('dots', { height: Number.NaN }))).toThrow(/width and a height/)
  })

  it('refuses more shapes than can sensibly be engraved', () => {
    expect(MAX_SHAPES).toBe(20000)
    for (const kind of ['honeycomb', 'scales', 'cells', 'dots'] as const) {
      expect(() => makeSheetPattern(input(kind, { size: 0.5 }))).toThrow(/Make the size larger/)
    }
  })

  it('refuses lines too fine to draw while one waits', () => {
    expect(() => makeSheetPattern(input('waves', { size: 0.5, gap: 0.5, rise: 0 }))).toThrow(/too many lines/)
    expect(() => makeSheetPattern(input('guilloche', { size: 1, gap: 1, rise: 0.5, strands: 24 }))).toThrow(/too many lines/)
  })

  it('puts numbers that make no sense back in range', () => {
    const made = makeSheetPattern(input('waves', { size: Number.NaN, line: Number.NaN, gap: Number.NaN, rise: -3, fade: 7, variety: -1, strands: 0 }))
    expect(made.count).toBeGreaterThan(0)
    expect(Number.isFinite(made.coverage)).toBe(true)
    // a size of nothing is the smallest size there is, not an endless loop
    expect(makeSheetPattern(input('chevrons', { size: -5, output: 'lines' })).repeats).toBe(W / 0.5)
  })
})
