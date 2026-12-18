import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/renderer/src/core/bezier/cubic'
import { type MandalaRing, artFile, dig, gcd, knot, mandala, mandalaFromSeed, maze, mazeDrawing, ownMotif, plait, spiroCounts, spirograph, wayThrough } from '../src/renderer/src/core/genart'
import { type Region, piecesOf, regionArea, regionBounds } from '../src/renderer/src/core/shape/region'
import { CUT_COLOR, ENGRAVE_COLOR, GUIDE_COLOR, SCORE_COLOR } from '../src/renderer/src/core/svg/laser'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

const RING: MandalaRing = { shape: 'petal', count: 6, at: 0.3, length: 0.5, width: 0.4, turn: 0, tilt: 0, mirror: false }
const pieces = (region: Region): number => piecesOf(region).length
const length = (points: Pt[]): number => points.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y)), 0)

describe('a mandala', () => {
  it('repeats a motif round the centre, evenly', () => {
    const made = mandala({ diameter: 100, rings: [RING], centre: 0, border: 0, own: null })
    expect(pieces(made.region!)).toBe(6)
    const b = regionBounds(made.region!)!
    // the first petal points straight up, its round end 80 % of the way out
    expect(b.y).toBeCloseTo(50 - 40, 1)
    // six petals: the drawing is the same about the up and down line
    expect(b.x + b.width / 2).toBeCloseTo(50, 1)
  })

  it('keeps its look at any size', () => {
    const small = mandala({ diameter: 50, rings: [RING], centre: 0.1, border: 0.02, own: null })
    const large = mandala({ diameter: 100, rings: [RING], centre: 0.1, border: 0.02, own: null })
    expect(regionArea(large.region!) / regionArea(small.region!)).toBeCloseTo(4, 1)
  })

  it('draws a circle ring as a band and a centre as a disc', () => {
    const made = mandala({ diameter: 100, rings: [{ ...RING, shape: 'circle', at: 0.6, length: 0.1 }], centre: 0.2, border: 0, own: null })
    expect(regionArea(made.region!)).toBeCloseTo(Math.PI * (35 * 35 - 30 * 30) + Math.PI * 10 * 10, -1)
    expect(pieces(made.region!)).toBe(2)
  })

  it('pairs a leaning motif with its mirror image, and the two never cancel where they cross', () => {
    const one = mandala({ diameter: 100, rings: [{ ...RING, count: 1, tilt: 20 }], centre: 0, border: 0, own: null })
    const pair = mandala({ diameter: 100, rings: [{ ...RING, count: 1, tilt: 20, mirror: true }], centre: 0, border: 0, own: null })
    const a = regionArea(one.region!)
    const both = regionArea(pair.region!)
    // they overlap near the inner end, so together they cover more than one but less than two
    expect(both).toBeGreaterThan(a * 1.2)
    expect(both).toBeLessThan(a * 2)
    // and nothing is left hollow where they cross
    expect(pair.region!.filter((ring) => ring.length > 2).length).toBe(pieces(pair.region!))
  })

  it('lays a motif of its own with its top pointing out', () => {
    // a triangle pointing up, as drawn in a file (y down)
    const tri: Region = [
      [
        { x: 0, y: 10 },
        { x: 10, y: 10 },
        { x: 5, y: 0 }
      ]
    ]
    const own = ownMotif(tri)
    const made = mandala({ diameter: 100, rings: [{ ...RING, shape: 'own', count: 1, width: 1 }], centre: 0, border: 0, own })
    const b = regionBounds(made.region!)!
    // its point is at the outer end, straight up, and it keeps its shape: as wide as it is long
    expect(b.y).toBeCloseTo(50 - 40, 3)
    expect(b.height).toBeCloseTo(25, 3)
    expect(b.width).toBeCloseTo(25, 3)
    const topMost = made.region![0].reduce((p, q) => (q.y < p.y ? q : p))
    expect(topMost.x).toBeCloseTo(50, 3)
  })

  it('makes the same mandala from the same number, and another from another', () => {
    expect(mandalaFromSeed(5)).toEqual(mandalaFromSeed(5))
    expect(mandalaFromSeed(5)).not.toEqual(mandalaFromSeed(6))
    for (let seed = 1; seed <= 12; seed++) {
      const m = mandalaFromSeed(seed)
      const made = mandala({ diameter: 100, ...m, own: null })
      const b = regionBounds(made.region!)!
      // everything stays near the size asked for
      expect(b.x).toBeGreaterThan(-8)
      expect(b.x + b.width).toBeLessThan(108)
      expect(m.rings.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('refuses more motifs than it can draw', () => {
    expect(() => mandala({ diameter: 100, rings: [{ ...RING, count: 1500, mirror: true }], centre: 0, border: 0, own: null })).toThrow(/most/)
  })
})

describe('a spirograph curve', () => {
  it('meets itself after as many turns as the teeth say', () => {
    expect(gcd(96, 52)).toBe(4)
    expect(spiroCounts(96, 52)).toEqual({ turns: 13, loops: 24 })
    expect(spiroCounts(105, 30)).toEqual({ turns: 2, loops: 7 })
  })

  it('fits the size asked for, with room for its line', () => {
    const made = spirograph({ diameter: 100, ring: 96, wheel: 52, pen: 0.8, outside: false, copies: 1, line: 0.4 })
    expect(made.lines).toHaveLength(1)
    expect(made.lines[0].closed).toBe(true)
    const reach = Math.max(...made.lines[0].points.map((p) => Math.hypot(p.x - 50, p.y - 50)))
    expect(reach).toBeCloseTo(49.8, 6)
    // the last point leads back to the first
    const pts = made.lines[0].points
    const step = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
    expect(Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y)).toBeLessThan(step * 1.5)
  })

  it('turns each copy to fall between the loops of the others', () => {
    const made = spirograph({ diameter: 100, ring: 60, wheel: 20, pen: 0.9, outside: false, copies: 2, line: 0 })
    expect(made.lines).toHaveLength(2)
    const angleOfFirst = (points: Pt[]): number => Math.atan2(points[0].x - 50, -(points[0].y - 50))
    // 3 loops, 2 copies: a sixth of a turn apart
    expect(angleOfFirst(made.lines[1].points) - angleOfFirst(made.lines[0].points)).toBeCloseTo(Math.PI / 3, 6)
  })

  it('rolls round the outside too, and refuses a wheel too large to roll inside', () => {
    expect(spirograph({ diameter: 80, ring: 40, wheel: 60, pen: 0.5, outside: true, copies: 1, line: 0 }).lines).toHaveLength(1)
    expect(() => spirograph({ diameter: 80, ring: 40, wheel: 60, pen: 0.5, outside: false, copies: 1, line: 0 })).toThrow(/fewer teeth/)
  })
})

describe('a maze', () => {
  const SQUARE = { shape: 'square' as const, columns: 12, rows: 8, width: 120, height: 80, diameter: 100, rings: 6, seed: 3 }

  it('has exactly one way between any two cells', () => {
    const { maze: m } = mazeDrawing(SQUARE)
    expect(m.open.size).toBe(12 * 8 - 1)
    const way = wayThrough(m)
    expect(way[0]).toBe(m.start)
    expect(way[way.length - 1]).toBe(m.goal)
    for (let i = 1; i < way.length; i++) expect(m.open.has(way[i - 1] < way[i] ? `${way[i - 1]}-${way[i]}` : `${way[i]}-${way[i - 1]}`)).toBe(true)
  })

  it('makes the same maze from the same seed', () => {
    expect([...mazeDrawing(SQUARE).maze.open].sort()).toEqual([...mazeDrawing(SQUARE).maze.open].sort())
    expect([...mazeDrawing({ ...SQUARE, seed: 4 }).maze.open].sort()).not.toEqual([...mazeDrawing(SQUARE).maze.open].sort())
  })

  it('draws a wall wherever there is no opening, with a way in and a way out', () => {
    const drawn = mazeDrawing(SQUARE)
    const inner = 11 * 8 * 10 + 12 * 7 * 10
    const openings = (12 * 8 - 1) * 10
    const border = 2 * (120 + 80) - 2 * 10
    expect(drawn.walls.reduce((sum, w) => sum + length(w.points), 0)).toBeCloseTo(inner - openings + border, 6)
  })

  it('builds round mazes from rings of cells that double as they grow', () => {
    const drawn = mazeDrawing({ ...SQUARE, shape: 'round', rings: 7 })
    const cells = drawn.maze.next.length
    expect(drawn.maze.open.size).toBe(cells - 1)
    expect(drawn.maze.goal).toBe(0)
    expect(wayThrough(drawn.maze)[0]).toBe(drawn.maze.start)
    // 1 in the middle, then 6, 12, 24 and so on
    expect(cells).toBe(1 + 6 + 12 + 24 + 24 + 24 + 24 + 48)
    // the outer wall is a circle less the way in
    const pts = drawn.walls[drawn.walls.length - 1].points
    expect(Math.max(...pts.map((p) => Math.abs(Math.hypot(p.x - 50, p.y - 50) - 50)))).toBeLessThan(1e-9)
  })

  it('cuts the paths out of a board that stays in one piece', () => {
    for (const shape of ['square', 'round'] as const) {
      const made = maze({ ...SQUARE, shape }, 2, { edge: 5 }, false)
      expect(pieces(made.region!)).toBe(1)
      const file = artFile(made, 'cut', 2)
      expect(file.pieces).toBe(1)
      expect((file.group.children[0] as FlatPath).style.stroke).toBe(CUT_COLOR)
    }
  })

  it('shows the way through as a guide that is not lasered', () => {
    const file = artFile(maze(SQUARE, 1, null, true), 'fill', 1)
    expect((file.group.children[0] as FlatPath).style.fill).toBe(ENGRAVE_COLOR)
    expect((file.group.children[1] as FlatPath).style.stroke).toBe(GUIDE_COLOR)
  })

  it('refuses walls as thick as the paths are wide', () => {
    expect(() => maze(SQUARE, 9.5, null, false)).toThrow(/thick/)
  })
})

describe('a Celtic knot', () => {
  it('weaves bands that go over and under in turn', () => {
    for (const [c, r, round] of [
      [4, 3, false],
      [3, 3, false],
      [12, 2, true]
    ] as const) {
      const { strands } = plait(c, r, round)
      for (const strand of strands) {
        const crossings = strand.filter((p) => p.over !== null)
        for (let i = 1; i < crossings.length; i++) expect(crossings[i].over).toBe(!crossings[i - 1].over)
        // and round the loop too
        if (crossings.length > 1) expect(crossings[0].over).toBe(!crossings[crossings.length - 1].over)
      }
      // every crossing is passed twice, once each way
      const passes = strands.reduce((n, s) => n + s.filter((p) => p.over !== null).length, 0)
      expect(passes).toBe(2 * (2 * c * r - c - (round ? 0 : r)))
    }
  })

  it('has as many bands as the two sides share a factor', () => {
    expect(plait(4, 3, false).strands).toHaveLength(1)
    expect(plait(4, 4, false).strands).toHaveLength(4)
    expect(plait(6, 4, false).strands).toHaveLength(2)
  })

  it('leaves a gap where a band goes under, so each crossing splits one band', () => {
    const made = knot({ shape: 'panel', columns: 4, rows: 3, width: 100, diameter: 100, inner: 40, band: 0.5, gap: 0.8 })
    expect(made.crossings).toBe(17)
    expect(pieces(made.region)).toBe(17)
    const b = regionBounds(made.region)!
    expect(b.x).toBeGreaterThan(-0.5)
    expect(b.x + b.width).toBeLessThan(100.5)
    expect(made.band).toBeCloseTo(0.5 * Math.SQRT2 * (100 / (8 + 0.5 * Math.SQRT2)), 6)
  })

  it('bends round into a ring that stays inside its size', () => {
    const made = knot({ shape: 'ring', columns: 16, rows: 2, width: 100, diameter: 100, inner: 50, band: 0.5, gap: 0.8 })
    expect(pieces(made.region)).toBe(made.crossings)
    const reach = made.region.flat().map((p) => Math.hypot(p.x - 50, p.y - 50))
    expect(Math.max(...reach)).toBeLessThan(50.05)
    expect(Math.min(...reach)).toBeGreaterThan(25 - 0.05)
  })

  it('refuses gaps too wide for the bands', () => {
    expect(() => knot({ shape: 'panel', columns: 4, rows: 3, width: 40, diameter: 100, inner: 40, band: 0.5, gap: 4 })).toThrow(/gaps/)
  })
})

describe('the file', () => {
  const made = () => knot({ shape: 'panel', columns: 2, rows: 2, width: 60, diameter: 100, inner: 40, band: 0.5, gap: 0.8 })

  it('engraves the shapes, or only their edges', () => {
    const fill = artFile(made(), 'fill', 0.5)
    const outline = artFile(made(), 'outline', 0.5)
    expect((fill.group.children[0] as FlatPath).style.fill).toBe(ENGRAVE_COLOR)
    expect((outline.group.children[0] as FlatPath).style.fill).toBe(ENGRAVE_COLOR)
    // the edges have holes where the bands were
    expect(outline.paths).toBeGreaterThan(fill.paths)
  })

  it('scores the edges, or centre lines as they are', () => {
    expect((artFile(made(), 'lines', 0.5).group.children[0] as FlatPath).style.stroke).toBe(SCORE_COLOR)
    const spiro = artFile(spirograph({ diameter: 50, ring: 60, wheel: 20, pen: 0.9, outside: false, copies: 1, line: 0 }), 'lines', 0.3)
    expect(spiro.paths).toBe(1)
    expect((spiro.group.children[0] as FlatPath).style.stroke).toBe(SCORE_COLOR)
  })

  it('leaves room round the art on the page', () => {
    const file = artFile(made(), 'fill', 0.5)
    expect(file.page.x).toBeCloseTo(-2, 6)
    expect(file.page.width).toBeCloseTo(64, 6)
  })
})

describe('digging', () => {
  it('reaches every cell of any connected grid', () => {
    const next = [[1], [0, 2], [1, 3], [2]]
    expect(dig(next, 0, 1).size).toBe(3)
  })
})
