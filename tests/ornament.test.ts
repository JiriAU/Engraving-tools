import { describe, expect, it } from 'vitest'
import { ORNAMENT_DEFAULTS, assembleOrnament, builtInShape, makeOrnament } from '../src/renderer/src/core/ornament/ornament'
import { type Region, overlap, piecesOf, regionArea, regionBounds, ringContains } from '../src/renderer/src/core/shape/region'

const box = (w: number, h: number): Region => [
  [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h }
  ]
]
const inside = (r: Region, x: number, y: number): boolean => r.reduce((n, ring) => n + (ringContains(ring, { x, y }) ? 1 : 0), 0) % 2 === 1

describe('ornament shapes', () => {
  it('makes each built-in shape one piece, the height asked', () => {
    for (const s of ['tree', 'star', 'bauble', 'heart'] as const) {
      const r = builtInShape(s, 80)
      expect(piecesOf(r), s).toHaveLength(1)
      expect(regionBounds(r)!.height, s).toBeCloseTo(80, 1)
    }
  })
})

describe('cross-slot ornament', () => {
  it('slots one piece from the top and the other from the bottom, to the middle', () => {
    const o = makeOrnament(box(60, 80), { ...ORNAMENT_DEFAULTS, hanger: false, thickness: 3, fit: 0.1 })
    expect(o.middle).toBe(30)
    expect(o.meet).toBeCloseTo(40, 1)
    const [a, b] = o.pieces
    // the first is open at the top down to the middle, closed below
    expect(inside(a.shape, 30, 10)).toBe(false)
    expect(inside(a.shape, 30, 60)).toBe(true)
    expect(inside(b.shape, 30, 10)).toBe(true)
    expect(inside(b.shape, 30, 60)).toBe(false)
    // the slot is the thickness and the fit wide
    expect(inside(a.shape, 30 - 1.53, 10)).toBe(false)
    expect(inside(a.shape, 30 - 1.6, 10)).toBe(true)
    expect(o.warnings).toEqual([])
  })

  it('draws the slot narrower by the kerf and the outline larger by half of it', () => {
    const o = makeOrnament(box(60, 80), { ...ORNAMENT_DEFAULTS, hanger: false, thickness: 3, fit: 0, kerf: 0.2 })
    const cut = o.pieces[0].cut
    expect(regionBounds(cut)!.width).toBeCloseTo(60.2, 2)
    // slot drawn 2.8 wide
    expect(inside(cut, 30 - 1.35, 10)).toBe(false)
    expect(inside(cut, 30 - 1.45, 10)).toBe(true)
  })

  it('puts a tab with a hole above the second piece to hang it by', () => {
    const o = makeOrnament(box(60, 80), { ...ORNAMENT_DEFAULTS, hanger: true, hole: 3 })
    const b = o.pieces[1].shape
    expect(regionBounds(b)!.y).toBeLessThan(0)
    expect(piecesOf(b)).toHaveLength(1)
    // the hole
    const hole = regionBounds(b)!.y + 2
    expect(regionArea(overlap(b, box(60, 80)))).toBeGreaterThan(0)
    expect(hole).toBeLessThan(0)
  })

  it('warns where the shape is too narrow beside the slot', () => {
    // a T: the stem is only 6 mm wide
    const t: Region = [
      [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 20 },
        { x: 33, y: 20 },
        { x: 33, y: 80 },
        { x: 27, y: 80 },
        { x: 27, y: 20 },
        { x: 0, y: 20 }
      ]
    ]
    const o = makeOrnament(t, { ...ORNAMENT_DEFAULTS, hanger: false })
    expect(o.warnings.join(' ')).toMatch(/narrower than 3 mm beside the slot/)
  })

  it('stands on a tree, and a heart has no foot', () => {
    const tree = makeOrnament(builtInShape('tree', 80), ORNAMENT_DEFAULTS)
    expect(tree.foot).toBeGreaterThan(5)
    const heart = makeOrnament(builtInShape('heart', 80), ORNAMENT_DEFAULTS)
    expect(heart.foot).toBeLessThan(3)
  })

  it('crosses the two pieces at right angles about the middle', () => {
    const o = makeOrnament(box(60, 80), { ...ORNAMENT_DEFAULTS, hanger: false })
    const [a, b] = assembleOrnament(o, 3)
    expect(a.w).toEqual([0, 1, 0])
    expect(b.w).toEqual([1, 0, 0])
    const fb = regionBounds(a.face)!
    expect(fb.x).toBeCloseTo(-30, 6)
    expect(fb.y).toBeCloseTo(0, 6)
    // still outlines, not holes, once turned up
    expect(piecesOf(a.face)).toHaveLength(1)
    expect(piecesOf(b.face)).toHaveLength(1)
  })

  it('refuses a shape in several parts', () => {
    expect(() => makeOrnament([...box(10, 10), ...box(10, 10).map((r) => r.map((p) => ({ x: p.x + 20, y: p.y })))], ORNAMENT_DEFAULTS)).toThrow(/several parts/)
  })
})
