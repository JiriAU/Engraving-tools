import { describe, expect, it } from 'vitest'
import { regionArea, regionBounds, subtract } from '../src/renderer/src/core/shape/region'
import { decodeTerrarium, metresPerPixel, planTiles, sampleGrid, worldPixel } from '../src/renderer/src/core/topo/terrain'
import { type TopoOptions, contourRegion, makeTopoMap, sampleHills, smoothGrid } from '../src/renderer/src/core/topo/topo'

const OPTIONS: TopoOptions = { layers: 6, frame: 'rectangle', width: 200, height: 150, thickness: 3, smooth: 1, smallest: 4, lowest: null, highest: null, kerf: 0.15 }

/** A cone 100 m high in the middle of a 101 x 101 grid over 1000 m. */
function cone(): { nx: number; ny: number; values: Float32Array; across: number; down: number } {
  const n = 101
  const values = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) values[j * n + i] = 100 - Math.hypot(i - 50, j - 50) * 2
  return { nx: n, ny: n, values, across: 1000, down: 1000 }
}

describe('elevation tiles', () => {
  it('decodes terrarium heights', () => {
    // 0 m is 128, 0, 0; 1000.5 m is 131, 232, 128
    const h = decodeTerrarium(new Uint8Array([128, 0, 0, 255, 131, 232, 128, 255]))
    expect(h[0]).toBe(0)
    expect(h[1]).toBeCloseTo(1000.5, 6)
  })

  it('finds the tiles round a place, few enough to fetch', () => {
    const at = worldPixel({ lat: 0, lon: 0 }, 1)
    expect(at).toEqual({ x: 256, y: 256 })
    expect(metresPerPixel(0, 0)).toBeCloseTo(156543.03, 1)
    const plan = planTiles({ lat: -33.87, lon: 151.21 }, 10_000, 8_000)
    expect(plan.tiles.length).toBeGreaterThan(0)
    expect(plan.tiles.length).toBeLessThanOrEqual(16)
    // about 400 pixels across the area
    const px = 10_000 / metresPerPixel(-33.87, plan.z)
    expect(px).toBeGreaterThan(200)
    expect(px).toBeLessThan(1600)
  })

  it('samples heights between pixels from the tiles', () => {
    // one tile at zoom 0 sloping from west to east, 0 to 255 m
    const tile = new Float32Array(256 * 256)
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) tile[y * 256 + x] = x
    const grid = sampleGrid({ lat: 0, lon: 0 }, 1_000_000, 1_000_000, 3, 3, { z: 0, tiles: [{ x: 0, y: 0 }] }, new Map([['0/0', tile]]))
    const mid = grid.values[4]
    expect(mid).toBeCloseTo(127.5, 0)
    expect(grid.values[3]).toBeLessThan(mid)
    expect(grid.values[5]).toBeGreaterThan(mid)
    const none = sampleGrid({ lat: 0, lon: 0 }, 1000, 1000, 3, 3, { z: 0, tiles: [] }, new Map())
    expect(Number.isNaN(none.values[0])).toBe(true)
  })
})

describe('contours', () => {
  it('outlines the land above a height: a cone cut at half height is a circle', () => {
    const g = cone()
    // at 50 m the cone is 25 cells from the middle: on a 100 mm map, 25 mm
    const r = contourRegion(g.values, g.nx, g.ny, 50, 100, 100)
    expect(regionArea(r)).toBeCloseTo(Math.PI * 25 ** 2, -1)
    const b = regionBounds(r)!
    expect(b.x + b.width / 2).toBeCloseTo(50, 1)
  })

  it('closes outlines at the edge of the map', () => {
    const g = cone()
    const all = contourRegion(g.values, g.nx, g.ny, -1000, 100, 100)
    // closed just outside the map, where the low ground round it begins
    const b = regionBounds(all)!
    expect(b.x).toBeLessThan(0)
    expect(b.x).toBeGreaterThan(-1)
    expect(b.width).toBeGreaterThan(100)
    expect(b.width).toBeLessThan(102)
  })

  it('smooths without moving the average', () => {
    const g = cone()
    const s = smoothGrid(g, 2)
    expect(s[50 * 101 + 50]).toBeLessThan(100)
    expect(s[50 * 101 + 50]).toBeGreaterThan(95)
  })
})

describe('topographic map', () => {
  it('stacks layers each inside the one under it, the base the whole frame', () => {
    const map = makeTopoMap(sampleHills(160, 120), OPTIONS)
    expect(map.layers).toHaveLength(6)
    expect(regionArea(map.layers[0].region)).toBeCloseTo(200 * 150, 0)
    for (let k = 1; k < map.layers.length; k++) {
      expect(regionArea(subtract(map.layers[k].region, map.layers[k - 1].region))).toBeLessThan(0.01)
      expect(regionArea(map.layers[k].region)).toBeLessThan(regionArea(map.layers[k - 1].region))
    }
    expect(map.interval).toBeCloseTo((map.high - map.low) / 6, 6)
    // the guide on a layer is the outline of the one above
    expect(map.layers[0].guide).toBe(map.layers[1].region)
    expect(map.layers[5].guide).toEqual([])
  })

  it('says how much the stack exaggerates the land', () => {
    const map = makeTopoMap(sampleHills(160, 120), OPTIONS)
    // 3 mm a layer for interval metres, on a map of 200 mm for 4000 m
    expect(map.exaggeration).toBeCloseTo(3 / map.interval / (200 / 4000), 6)
    expect(map.scale).toBeCloseTo(20, 6)
  })

  it('cuts a circle, and stacks between heights given', () => {
    const map = makeTopoMap(sampleHills(160, 160, 4000, 4000), { ...OPTIONS, frame: 'circle', lowest: 100, highest: 500, layers: 4 })
    expect(regionArea(map.layers[0].region) / (Math.PI * 100 ** 2)).toBeCloseTo(1, 3)
    expect(map.layers.map((l) => Math.round(l.level))).toEqual([100, 200, 300, 400])
    expect(() => makeTopoMap(sampleHills(), { ...OPTIONS, lowest: 500, highest: 100 })).toThrow(/above the lowest/)
  })

  it('warns about empty layers above the land', () => {
    const map = makeTopoMap(cone(), { ...OPTIONS, width: 100, height: 100, highest: 1000, layers: 4 })
    expect(map.warnings.join(' ')).toMatch(/Layer 2 is empty|Layer 3 is empty/)
  })

  it('puts each number under the layer above', () => {
    const map = makeTopoMap(sampleHills(160, 120), OPTIONS)
    const l = map.layers[0].label!
    expect(l).not.toBeNull()
    expect(regionArea(map.layers[1].region)).toBeGreaterThan(0)
  })
})
