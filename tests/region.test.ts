import { describe, expect, it } from 'vitest'
import { circle, flattenSubpath, grow, holesOf, mirrorRegion, overlap, piecesOf, regionArea, regionBounds, regionOf, regionOfArtwork, regionToSubpaths, ringContains, roomyPoint, strokeRegion, subtract, unite, withoutHoles } from '../src/renderer/src/core/shape/region'
import { ellipsePath, rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatGroup, PathStyle } from '../src/renderer/src/core/svg/types'

const fill: PathStyle = { fill: '#000', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
const square = (x: number, y: number, s: number) => regionOf(rectPath(x, y, s, s))

describe('regions', () => {
  it('cuts curves finely enough to stay within the tolerance', () => {
    const pts = flattenSubpath(ellipsePath(0, 0, 30, 30)[0], 0.02)
    expect(pts.length).toBeGreaterThan(40)
    for (const p of pts) expect(Math.abs(Math.hypot(p.x, p.y) - 30)).toBeLessThan(0.03)
    // a straight line stays two points
    expect(flattenSubpath(rectPath(0, 0, 10, 10)[0])).toHaveLength(4)
  })

  it('measures areas, with holes counted out', () => {
    expect(regionArea(square(0, 0, 10))).toBeCloseTo(100, 6)
    const ring = regionOf([...rectPath(0, 0, 10, 10), ...rectPath(3, 3, 4, 4)], 'evenodd')
    expect(regionArea(ring)).toBeCloseTo(84, 6)
    expect(holesOf(ring)).toHaveLength(1)
    expect(regionArea(withoutHoles(ring))).toBeCloseTo(100, 6)
    // the same two squares under the nonzero rule are one solid square
    expect(regionArea(regionOf([...rectPath(0, 0, 10, 10), ...rectPath(3, 3, 4, 4)], 'nonzero'))).toBeCloseTo(100, 6)
  })

  it('joins, subtracts and intersects', () => {
    const a = square(0, 0, 10)
    const b = square(5, 0, 10)
    expect(regionArea(unite(a, b))).toBeCloseTo(150, 6)
    expect(unite(a, b)).toHaveLength(1)
    expect(regionArea(subtract(a, b))).toBeCloseTo(50, 6)
    expect(regionArea(overlap(a, b))).toBeCloseTo(50, 6)
    expect(unite(a, square(20, 0, 10))).toHaveLength(2)
  })

  it('grows with round corners and shrinks back', () => {
    const grown = grow(square(0, 0, 20), 2)
    // the square, four 2 mm strips and four quarter circles
    // (the corners are many short straight pieces, so a touch under the true arc)
    expect(Math.abs(regionArea(grown) - (400 + 160 + Math.PI * 4))).toBeLessThan(0.3)
    expect(regionBounds(grown)).toMatchObject({ x: -2, y: -2, width: 24, height: 24 })
    expect(regionArea(grow(square(0, 0, 20), -2))).toBeCloseTo(256, 3)
    expect(grow(square(0, 0, 3), -2)).toEqual([])
  })

  it('closes a gap when grown and shrunk again', () => {
    const two = unite(square(0, 0, 10), square(11, 0, 10))
    expect(two).toHaveLength(2)
    const closed = grow(grow(two, 1), -1)
    expect(closed).toHaveLength(1)
    expect(regionArea(closed)).toBeGreaterThan(205)
  })

  it('gives a stroke its width', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 10, y: 0 }
    ]
    expect(regionArea(strokeRegion(line, false, 2))).toBeCloseTo(20, 3)
    expect(Math.abs(regionArea(strokeRegion(line, false, 2, true)) - (20 + Math.PI))).toBeLessThan(0.2)
    expect(strokeRegion(line, false, 0)).toEqual([])
  })

  it('makes circles of the right size', () => {
    expect(regionArea([circle(0, 0, 5)])).toBeCloseTo(Math.PI * 25, 0)
  })

  it('covers fills, strokes and image rectangles of artwork', () => {
    const art: FlatGroup = {
      type: 'group',
      children: [
        { type: 'path', subpaths: rectPath(0, 0, 10, 10), style: fill },
        { type: 'path', subpaths: [{ start: { x: 20, y: 5 }, segs: [{ c1: { x: 23, y: 5 }, c2: { x: 27, y: 5 }, p: { x: 30, y: 5 } }], closed: false }], style: { ...fill, fill: null, stroke: '#000', strokeWidth: 2 } },
        { type: 'image', href: 'data:', matrix: [5, 0, 0, 5, 40, 0], opacity: 1 }
      ]
    }
    const region = regionOfArtwork(art)
    expect(region).toHaveLength(3)
    expect(regionArea(region)).toBeCloseTo(100 + 20 + 25, 3)
  })

  it('turns back into closed outlines', () => {
    const subs = regionToSubpaths(grow(square(0, 0, 20), 2))
    expect(subs).toHaveLength(1)
    expect(subs[0].closed).toBe(true)
    expect(subs[0].segs.length).toBeGreaterThan(8)
  })

  it('sorts a region into its pieces, each with its own holes', () => {
    // a frame, a small square inside its opening, and a square beside it
    const frame = regionOf([...rectPath(0, 0, 30, 30), ...rectPath(5, 5, 20, 20)], 'evenodd')
    const pieces = piecesOf(unite(frame, square(12, 12, 6), square(40, 0, 10)))
    expect(pieces).toHaveLength(3)
    const areas = pieces.map((p) => Math.round(regionArea(p))).sort((a, b) => a - b)
    expect(areas).toEqual([36, 100, 500])
    // the frame keeps its opening; the square inside it has none
    expect(pieces.find((p) => Math.round(regionArea(p)) === 500)).toHaveLength(2)
    expect(pieces.find((p) => Math.round(regionArea(p)) === 36)).toHaveLength(1)
  })

  it('finds a point with room around it, in the roomiest piece', () => {
    const two = unite(square(0, 0, 4), square(10, 0, 20))
    const at = roomyPoint(two, 3)
    expect(at).not.toBeNull()
    expect(at!.x).toBeGreaterThanOrEqual(13)
    expect(at!.x).toBeLessThanOrEqual(27)
    expect(at!.y).toBeGreaterThanOrEqual(3)
    expect(at!.y).toBeLessThanOrEqual(17)
    // nowhere has 11 mm of room in a 20 mm square
    expect(roomyPoint(two, 11)).toBeNull()
    // in a frame the point lies in the material, not in the opening
    const frame = regionOf([...rectPath(0, 0, 30, 30), ...rectPath(5, 5, 20, 20)], 'evenodd')
    const inFrame = roomyPoint(frame, 1.5)!
    expect(ringContains(frame[0], inFrame) && !ringContains(holesOf(frame)[0], inFrame)).toBe(true)
  })

  it('turns a region over without turning its holes into shapes', () => {
    const frame = regionOf([...rectPath(0, 0, 30, 20), ...rectPath(2, 5, 10, 10)], 'evenodd')
    const over = mirrorRegion(frame, 15)
    expect(regionArea(over)).toBeCloseTo(regionArea(frame), 6)
    expect(holesOf(over)).toHaveLength(1)
    // the opening that was near the left edge is now near the right one
    expect(regionBounds(holesOf(over))).toMatchObject({ x: 18, width: 10 })
    expect(regionArea(grow(over, 1))).toBeGreaterThan(regionArea(over))
  })
})
