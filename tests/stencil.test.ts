import { describe, expect, it } from 'vitest'
import { holesOf, overlap, regionArea, regionBounds, regionOf, ringContains, unite } from '../src/renderer/src/core/shape/region'
import { type Bridge, type StencilOptions, bridgeAt, countIslands, onBridge, placeBridges, stencil, stencilFile, stencilPreview, STENCIL_COLORS } from '../src/renderer/src/core/shape/stencil'
import { CUT_COLOR, usesColor } from '../src/renderer/src/core/svg/laser'
import { ellipsePath, rectPath } from '../src/renderer/src/core/svg/shapes'

const OPTS: StencilOptions = { width: 1.5, kerf: 0, minWidth: 0, border: null }
/** a letter O: 30 wide and 40 tall, with a stroke of 5 at the sides and 4 at the top and bottom */
const letterO = regionOf([...ellipsePath(15, 20, 15, 20), ...ellipsePath(15, 20, 10, 16)], 'evenodd')
/** a square frame 40 across with a band 5 wide */
const frame = regionOf([...rectPath(0, 0, 40, 40), ...rectPath(5, 5, 30, 30)], 'evenodd')
/** a letter B, more or less: a block with two openings, one above the other */
const letterB = regionOf([...rectPath(0, 0, 30, 50), ...rectPath(6, 6, 18, 16), ...rectPath(6, 28, 18, 16)], 'evenodd')
const solid = regionOf(rectPath(0, 0, 20, 20))
const length = (b: Bridge) => Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y)

describe('islands', () => {
  it('counts what the cut goes all the way around', () => {
    expect(countIslands(solid)).toBe(0)
    expect(countIslands(letterO)).toBe(1)
    expect(countIslands(letterB)).toBe(2)
    // a ring inside the opening of a ring: the opening of each is an island
    const target = unite(letterO, regionOf([...ellipsePath(15, 20, 6, 6), ...ellipsePath(15, 20, 3, 3)], 'evenodd'))
    expect(countIslands(target)).toBe(2)
  })
})

describe('placing bridges', () => {
  it('gives an island two bridges across the narrowest part of the cut, on opposite sides', () => {
    const bridges = placeBridges(letterO, 2, 1.5)
    expect(bridges).toHaveLength(2)
    // the stroke is 4 at the top and bottom and 5 at the sides
    for (const b of bridges) {
      expect(length(b)).toBeCloseTo(4, 1)
      expect(b.a.x).toBeCloseTo(15, 0)
    }
    expect(Math.abs(bridges[0].a.y - bridges[1].a.y)).toBeCloseTo(32, 0)
  })

  it('prefers upright bridges where the cut is as narrow all round', () => {
    const bridges = placeBridges(frame, 2, 1.5)
    expect(bridges).toHaveLength(2)
    for (const b of bridges) {
      expect(length(b)).toBeCloseTo(5, 6)
      expect(Math.abs(b.b.x - b.a.x)).toBeLessThan(1e-6)
    }
    // one above the island and one below it, in the middle and not at a corner
    expect(bridges.map((b) => Math.round(b.b.y)).sort((p, q) => p - q)).toEqual([0, 40])
    for (const b of bridges) expect(b.a.x).toBeCloseTo(20, 0)
  })

  it('places as many as asked, spread round the island', () => {
    expect(placeBridges(frame, 1, 1.5)).toHaveLength(1)
    const three = placeBridges(frame, 3, 1.5)
    expect(three).toHaveLength(3)
    // no two start within a quarter of the way round of each other: 120 round, so 30 apart
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(three[i].a.x - three[j].a.x, three[i].a.y - three[j].a.y)).toBeGreaterThan(20)
  })

  it('bridges every island, and none where there is no island', () => {
    expect(placeBridges(solid, 2, 1.5)).toEqual([])
    expect(placeBridges(letterB, 2, 1.5)).toHaveLength(4)
    expect(placeBridges(unite(letterO, regionOf(rectPath(40, 0, 10, 40))), 2, 1.5)).toHaveLength(2)
  })

  it('gives a tiny island one bridge only', () => {
    const dot = regionOf([...ellipsePath(5, 5, 5, 5), ...ellipsePath(5, 5, 0.6, 0.6)], 'evenodd')
    expect(placeBridges(dot, 2, 1.5)).toHaveLength(1)
  })
})

describe('stencil', () => {
  it('leaves the bridges standing, so that nothing is loose', () => {
    const bare = stencil(letterO, [], OPTS)
    expect(bare.islands).toBe(1)
    expect(bare.loose).toHaveLength(1)
    expect(bare.bridges).toBe(0)

    const made = stencil(letterO, placeBridges(letterO, 2, 1.5), OPTS)
    expect(made.loose).toHaveLength(0)
    expect(holesOf(made.cut)).toHaveLength(0)
    expect(made.bridges).toBe(2)
    expect(made.single).toBe(0)
    // two strips 1.5 wide across a stroke of 4
    expect(regionArea(made.strips)).toBeCloseTo(2 * 1.5 * 4, 0)
    expect(regionArea(made.cut)).toBeCloseTo(regionArea(letterO) - regionArea(made.strips), 3)
    // the letter is now two halves
    expect(made.cut).toHaveLength(2)
  })

  it('draws the strips wider by the kerf', () => {
    const bridges = placeBridges(frame, 2, 2)
    const plain = stencil(frame, bridges, { ...OPTS, width: 2 })
    const wider = stencil(frame, bridges, { ...OPTS, width: 2, kerf: 0.2 })
    expect(regionArea(plain.strips)).toBeCloseTo(2 * 2 * 5, 3)
    expect(regionArea(wider.strips)).toBeCloseTo(2 * 2.2 * 5, 3)
  })

  it('says when an island hangs by one bridge', () => {
    const made = stencil(letterO, placeBridges(letterO, 1, 1.5), OPTS)
    expect(made.loose).toHaveLength(0)
    expect(made.single).toBe(1)
  })

  it('holds an island inside an island, each through its own cut', () => {
    const target = unite(letterO, regionOf([...ellipsePath(15, 20, 6, 6), ...ellipsePath(15, 20, 3, 3)], 'evenodd'))
    const bridges = placeBridges(target, 2, 1)
    expect(bridges).toHaveLength(4)
    const made = stencil(target, bridges, { ...OPTS, width: 1 })
    expect(made.islands).toBe(2)
    expect(made.loose).toHaveLength(0)
    // with only the inner ring bridged, the outer island is loose and takes the inner one with it
    const inner = bridges.filter((b) => Math.hypot(b.a.x - 15, b.a.y - 20) < 4)
    expect(inner).toHaveLength(2)
    expect(stencil(target, inner, { ...OPTS, width: 1 }).loose).toHaveLength(1)
  })

  it('meets a curved edge over the whole width of a bridge', () => {
    // a small round island: its edge falls away quickly on both sides of where the bridge lands
    const ring = regionOf([...ellipsePath(10, 10, 10, 10), ...ellipsePath(10, 10, 2, 2)], 'evenodd')
    const made = stencil(ring, [{ a: { x: 10, y: 8 }, b: { x: 10, y: 0 } }], { ...OPTS, width: 3 })
    expect(made.loose).toHaveLength(0)
    // no cut is left between the corners of the strip and the island: at the strip's sides the island's edge is 0.68 lower than its top
    expect(regionArea(overlap(made.cut, regionOf(rectPath(8.5, 0, 3, 8.6))))).toBeLessThan(0.01)
    expect(regionArea(made.strips)).toBeGreaterThan(3 * 8)
  })

  it('drops a bridge that no longer lies in a cut-out', () => {
    const made = stencil(letterO, [{ a: { x: 100, y: 100 }, b: { x: 104, y: 100 } }, { a: { x: 3, y: 3 }, b: { x: 3, y: 3 } }], OPTS)
    expect(made.bridges).toBe(0)
    expect(made.loose).toHaveLength(1)
  })

  it('adds an edge round the sheet when asked', () => {
    const made = stencil(frame, placeBridges(frame, 2, 1.5), { ...OPTS, border: { margin: 10, radius: 3 } })
    expect(made.border).not.toBeNull()
    expect(made.bounds).toMatchObject({ x: -10, y: -10, width: 60, height: 60 })
    // rounded corners take a little off the square
    expect(regionArea(made.border!)).toBeCloseTo(3600 - (4 - Math.PI) * 9, 0)
    expect(stencil(frame, [], OPTS).bounds).toMatchObject({ x: 0, y: 0, width: 40, height: 40 })
    const file = stencilFile(made)
    expect(file.children.map((c) => (c.type === 'group' ? c.id : ''))).toEqual(['cut', 'edge'])
    expect(usesColor(file, CUT_COLOR)).toBe(true)
    expect(stencilFile(stencil(frame, [], OPTS)).children).toHaveLength(1)
  })

  it('marks thin material between cut-outs, but not the bridges', () => {
    // two bars 1 apart
    const bars = unite(regionOf(rectPath(0, 0, 30, 10)), regionOf(rectPath(0, 11, 30, 10)))
    expect(regionArea(stencil(bars, [], { ...OPTS, minWidth: 2 }).thin)).toBeCloseTo(30, 0)
    const made = stencil(frame, placeBridges(frame, 2, 1.5), { ...OPTS, minWidth: 2, border: { margin: 10, radius: 0 } })
    expect(regionArea(made.thin)).toBe(0)
  })

  it('does not call the point of a sharp corner thin, but does a narrow tongue', () => {
    // a V cut out: the material between its arms comes to a point of some 28 degrees
    const v = unite([[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 12, y: 32 }, { x: 20, y: 0 }, { x: 24, y: 0 }, { x: 14, y: 40 }, { x: 10, y: 40 }]])
    expect(regionArea(stencil(v, [], { ...OPTS, minWidth: 1 }).thin)).toBe(0)
    // nor when a bridge lands on that point, as one across the foot of the V does
    const held = stencil(v, [{ a: { x: 12, y: 32 }, b: { x: 12, y: 40 } }], { ...OPTS, minWidth: 1 })
    expect(held.bridges).toBe(1)
    expect(held.cut).toHaveLength(2)
    expect(regionArea(held.thin)).toBe(0)
    // a comb: the tongue of material between two slots is 0.8 wide and 20 long
    const slots = unite(regionOf(rectPath(0, 0, 5, 20)), regionOf(rectPath(5.8, 0, 5, 20)), regionOf(rectPath(0, 20, 10.8, 5)))
    expect(regionArea(stencil(slots, [], { ...OPTS, minWidth: 1 }).thin)).toBeGreaterThan(12)
  })

  it('refuses nothing and no width', () => {
    expect(() => stencil([], [], OPTS)).toThrow(/nothing/)
    expect(() => stencil(frame, [], { ...OPTS, width: 0 })).toThrow(/width/)
  })

  it('shows the sheet, the holes, the bridges and what is loose', () => {
    const held = stencilPreview(stencil(letterO, placeBridges(letterO, 2, 1.5), OPTS), 5)
    expect(usesColor(held, STENCIL_COLORS.sheet) && usesColor(held, STENCIL_COLORS.hole) && usesColor(held, STENCIL_COLORS.bridge)).toBe(true)
    expect(usesColor(held, STENCIL_COLORS.loose)).toBe(false)
    expect(usesColor(stencilPreview(stencil(letterO, [], OPTS), 5), STENCIL_COLORS.loose)).toBe(true)
  })
})

describe('bridges by hand', () => {
  it('puts a bridge straight across the cut at a point', () => {
    // in the left side of the frame's band, nearer its outer edge
    const b = bridgeAt(frame, { x: 2, y: 20 })!
    expect(b.a).toMatchObject({ x: 0, y: 20 })
    expect(b.b.x).toBeCloseTo(5, 6)
    expect(b.b.y).toBeCloseTo(20, 6)
    // and from the island's side when that is nearer
    const c = bridgeAt(frame, { x: 20, y: 37 })!
    expect(c.a.y).toBeCloseTo(35, 6)
    expect(c.b.y).toBeCloseTo(40, 6)
    expect(stencil(frame, [b, c], OPTS).loose).toHaveLength(0)
  })

  it('makes none on the material', () => {
    expect(bridgeAt(frame, { x: 20, y: 20 })).toBeNull()
    expect(bridgeAt(frame, { x: -5, y: 20 })).toBeNull()
  })

  it('can be picked by a point on it', () => {
    const b = { a: { x: 0, y: 20 }, b: { x: 5, y: 20 } }
    expect(onBridge(b, 1.5, { x: 2, y: 20.7 })).toBe(true)
    expect(onBridge(b, 1.5, { x: 2, y: 21 })).toBe(false)
    expect(onBridge(b, 1.5, { x: 2, y: 21 }, 0.5)).toBe(true)
    expect(onBridge(b, 1.5, { x: 7, y: 20 })).toBe(false)
  })

  it('holds a design across a wide cut where a click asks for it', () => {
    // a disc with a small island in the middle, as an eye in a face
    const eye = regionOf([...ellipsePath(20, 20, 20, 20), ...ellipsePath(20, 20, 3, 3)], 'evenodd')
    const b = bridgeAt(eye, { x: 20, y: 30 })!
    expect(ringContains(regionOf(ellipsePath(20, 20, 3.01, 3.01))[0], b.a)).toBe(true)
    expect(b.b.y).toBeCloseTo(40, 1)
    expect(stencil(eye, [b], OPTS).loose).toHaveLength(0)
    expect(regionBounds(stencil(eye, [b], OPTS).strips)!.height).toBeCloseTo(17, 0)
  })
})
