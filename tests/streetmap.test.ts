import { describe, expect, it } from 'vitest'
import { boxAround, countOf, joinRings, overpassQuery, parseOverpass } from '../src/renderer/src/core/streetmap/osm'
import { sampleTown } from '../src/renderer/src/core/streetmap/sample'
import { STREET_WIDTHS, type StreetMapOptions, makeStreetMap, mapOutline, projection } from '../src/renderer/src/core/streetmap/streetmap'
import { overlap, regionArea, regionBounds, subtract } from '../src/renderer/src/core/shape/region'
import { MOST_DEGREES, mapFetch } from '../src/shared/map'

const CENTRE = { lat: -33.87, lon: 151.21 }
const OPTIONS: StreetMapOptions = {
  centre: CENTRE,
  radius: 1000,
  shape: 'circle',
  width: 100,
  height: 100,
  outline: null,
  widths: STREET_WIDTHS,
  river: 1.5,
  rail: 0.5,
  water: true,
  parks: true,
  mode: 'streets',
  border: 2
}

describe('OpenStreetMap data', () => {
  it('asks for a box round the place, the same distance each way', () => {
    const b = boxAround(CENTRE, 1000)
    expect((b.north - b.south) * 111_320).toBeCloseTo(2000, 3)
    expect((b.east - b.west) * 111_320 * Math.cos((CENTRE.lat * Math.PI) / 180)).toBeCloseTo(2000, 3)
    const q = overpassQuery(b)
    expect(q).toMatch(/^\[out:json\]/)
    expect(q).toContain('way["highway"]')
    expect(q).toMatch(/out geom;$/)
  })

  it('fetches only what the app asks for, and not too large an area', () => {
    const f = mapFetch({ kind: 'streets', ...boxAround(CENTRE, 1000) })
    expect(f.url).toBe('https://overpass-api.de/api/interpreter')
    expect(f.method).toBe('POST')
    expect(decodeURIComponent(f.body!.slice(5))).toContain('way["highway"]')
    expect(() => mapFetch({ kind: 'streets', south: 0, west: 0, north: MOST_DEGREES + 0.1, east: 0.1 })).toThrow(/too large/)
    expect(() => mapFetch({ kind: 'streets', south: 10, west: 0, north: 5, east: 0.1 })).toThrow(/not a place/)
    expect(mapFetch({ kind: 'elevation', z: 10, x: 941, y: 614 }).url).toBe('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/941/614.png')
    expect(() => mapFetch({ kind: 'elevation', z: 3, x: 9, y: 0 })).toThrow(/not an elevation tile/)
    expect(() => mapFetch({ kind: 'other' } as never)).toThrow()
  })

  it('reads streets by kind, rivers, water, parks and railways', () => {
    const data = parseOverpass(
      JSON.stringify({
        elements: [
          { type: 'way', tags: { highway: 'motorway' }, geometry: [CENTRE, { lat: -33.86, lon: 151.22 }] },
          { type: 'way', tags: { highway: 'residential' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { highway: 'footway' }, geometry: [CENTRE, null, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { highway: 'pedestrian', area: 'yes' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { highway: 'construction' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { waterway: 'river' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { railway: 'rail' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
          { type: 'way', tags: { leisure: 'park' }, geometry: [CENTRE, { lat: -33.86, lon: 151.2 }, { lat: -33.86, lon: 151.21 }, CENTRE] },
          {
            type: 'relation',
            tags: { natural: 'water' },
            members: [
              { type: 'way', role: 'outer', geometry: [CENTRE, { lat: -33.86, lon: 151.2 }] },
              { type: 'way', role: 'outer', geometry: [CENTRE, { lat: -33.86, lon: 151.21 }] },
              { type: 'way', role: 'outer', geometry: [{ lat: -33.86, lon: 151.21 }, { lat: -33.86, lon: 151.2 }] }
            ]
          }
        ]
      })
    )
    expect(data.roads.map((r) => r.cls)).toEqual(['motorway', 'street', 'path'])
    expect(data.roads[2].line).toHaveLength(2)
    expect(data.rivers).toHaveLength(1)
    expect(data.rail).toHaveLength(1)
    expect(data.parks).toHaveLength(1)
    expect(data.water).toHaveLength(1)
    expect(data.water[0]).toHaveLength(4)
    expect(countOf(data)).toBe(7)
  })

  it('joins member lines into rings, turning them where needed', () => {
    const a = { lat: 0, lon: 0 }
    const b = { lat: 0, lon: 1 }
    const c = { lat: 1, lon: 1 }
    const rings = joinRings([[a, b], [a, c], [b, c]])
    expect(rings).toHaveLength(1)
    expect(rings[0][0]).toEqual(rings[0][rings[0].length - 1])
  })

  it('refuses what is not an Overpass answer', () => {
    expect(() => parseOverpass('<osm/>')).toThrow(/JSON was expected/)
    expect(() => parseOverpass('{"a":1}')).toThrow(/no elements/)
  })
})

describe('street map', () => {
  const data = parseOverpass(sampleTown(CENTRE))

  it('puts the centre in the middle of the map, north up, at the scale asked', () => {
    const at = projection(CENTRE, 0.05, { x: 0, y: 0, width: 100, height: 100 })
    expect(at(CENTRE)).toEqual({ x: 50, y: 50 })
    const north = at({ lat: CENTRE.lat + 1000 / 111_320, lon: CENTRE.lon })
    expect(north.x).toBeCloseTo(50, 9)
    expect(north.y).toBeCloseTo(0, 6)
  })

  it('makes circles, rectangles and hearts the size asked', () => {
    expect(regionBounds(mapOutline({ shape: 'circle', width: 90, height: 0, outline: null }))!.width).toBeCloseTo(90, 1)
    const rect = regionBounds(mapOutline({ shape: 'rectangle', width: 120, height: 80, outline: null }))!
    expect([rect.width, rect.height]).toEqual([120, 80])
    expect(regionBounds(mapOutline({ shape: 'heart', width: 80, height: 0, outline: null }))!.width).toBeCloseTo(80, 6)
    expect(() => mapOutline({ shape: 'outline', width: 80, height: 0, outline: null })).toThrow(/Open an SVG/)
  })

  it('engraves the streets inside the border, with the border ring, and the water and parks apart', () => {
    const map = makeStreetMap(data, OPTIONS)
    expect(regionArea(map.engrave)).toBeGreaterThan(100)
    // nothing engraved outside the map
    expect(regionArea(subtract(map.engrave, map.shape))).toBeLessThan(0.01)
    expect(regionArea(map.water)).toBeGreaterThan(10)
    expect(regionArea(map.parks)).toBeGreaterThan(10)
    expect(regionArea(overlap(map.water, map.parks))).toBeLessThan(0.01)
    // the border ring: the whole edge is engraved
    const ring = Math.PI * (50 ** 2 - 48 ** 2)
    expect(regionArea(map.engrave)).toBeGreaterThan(ring)
    expect(map.scale).toBeCloseTo(20, 6)
    expect(map.warnings).toEqual([])
  })

  it('draws main roads wider than streets', () => {
    const only = (cls: keyof typeof STREET_WIDTHS): number =>
      regionArea(makeStreetMap({ ...data, rivers: [], rail: [], water: [], parks: [], roads: data.roads.filter((r) => r.cls === cls) }, { ...OPTIONS, border: 0 }).engrave)
    const one = (cls: keyof typeof STREET_WIDTHS): number => data.roads.filter((r) => r.cls === cls).length
    // the main road crosses the whole map, about 100 mm of it, at its own width
    expect(one('primary')).toBe(1)
    expect(only('primary')).toBeGreaterThan(90 * STREET_WIDTHS.primary)
    expect(only('primary')).toBeLessThan(120 * STREET_WIDTHS.primary)
  })

  it('leaves the streets standing and engraves the ground, in the other mode', () => {
    const streets = makeStreetMap(data, { ...OPTIONS, border: 0, water: false, parks: false })
    const ground = makeStreetMap(data, { ...OPTIONS, border: 0, water: false, parks: false, mode: 'ground' })
    expect(regionArea(ground.engrave) + regionArea(streets.engrave)).toBeCloseTo(regionArea(ground.shape), -1)
    expect(regionArea(overlap(ground.engrave, streets.engrave))).toBeLessThan(0.5)
  })

  it('warns when no street falls inside', () => {
    const far = makeStreetMap(data, { ...OPTIONS, centre: { lat: 10, lon: 10 } })
    expect(far.warnings.join(' ')).toMatch(/No streets/)
  })
})
