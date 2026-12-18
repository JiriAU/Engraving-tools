import { describe, expect, it } from 'vitest'
import { NAMED_BRIGHTER_THAN, type StarMapOptions, starMap, starSize } from '../src/renderer/src/core/starmap/chart'
import { PLACES, describeLatLon, homePlace } from '../src/renderer/src/core/starmap/places'
import { CATALOGUE, CONSTELLATIONS, horizontal, precession, project, starsTo } from '../src/renderer/src/core/starmap/sky'
import { clockToUtc, julianDay, knownZone, siderealTime, zoneOffset } from '../src/renderer/src/core/starmap/time'
import { regionArea, regionBounds, regionOf } from '../src/renderer/src/core/shape/region'
import { rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatGroup, FlatNode } from '../src/renderer/src/core/svg/types'

const utc = (iso: string): number => Date.parse(iso)

function paths(group: FlatGroup, id: string): FlatNode[] {
  const g = group.children.find((c) => c.type === 'group' && c.id === id)
  return g && g.type === 'group' ? g.children : []
}
const inkArea = (group: FlatGroup): number => regionArea(paths(group, 'engrave').flatMap((n) => (n.type === 'path' ? regionOf(n.subpaths) : [])))

/** Lettering for tests: a box for every letter, three fifths as wide as it is tall. */
const boxes = (text: string, h: number) => {
  const w = h * 0.6
  const subpaths = [...text].flatMap((c, i) => (c === ' ' ? [] : rectPath(i * w * 1.2, -h, w, h)))
  return { subpaths, minX: 0, maxX: text.length * w * 1.2 - w * 0.2 }
}

const SYDNEY: StarMapOptions = {
  utcMs: utc('2026-12-18T10:00:00Z'),
  latitude: -33.87,
  longitude: 151.21,
  diameter: 200,
  projection: 'stereographic',
  faintest: 5,
  smallest: 0.35,
  largest: 3,
  ring: 1.5,
  lines: { width: 0.3, gap: 0.6 },
  constellationNames: null,
  starNames: null,
  cardinal: null,
  text: { lines: [], capHeight: 5 },
  engrave: 'stars',
  cut: null
}

describe('clock time', () => {
  it('knows summer time from the system’s time zones', () => {
    expect(zoneOffset(utc('2026-12-18T10:00:00Z'), 'Australia/Sydney')).toBe(660)
    expect(zoneOffset(utc('2026-06-18T10:00:00Z'), 'Australia/Sydney')).toBe(600)
    expect(zoneOffset(utc('2026-06-18T10:00:00Z'), 'Australia/Brisbane')).toBe(600)
    expect(zoneOffset(utc('2026-01-01T00:00:00Z'), 'Asia/Kathmandu')).toBe(345)
    expect(knownZone('Australia/Sydney')).toBe(true)
    expect(knownZone('Nowhere/Atlantis')).toBe(false)
  })

  it('turns a clock time into universal time', () => {
    expect(clockToUtc({ year: 2026, month: 12, day: 18, hour: 21, minute: 0 }, 'Australia/Sydney')).toBe(utc('2026-12-18T10:00:00Z'))
    expect(clockToUtc({ year: 1950, month: 1, day: 1, hour: 20, minute: 0 }, 'Europe/Prague')).toBe(utc('1950-01-01T19:00:00Z'))
    expect(clockToUtc({ year: 2026, month: 7, day: 4, hour: 22, minute: 30 }, 'America/New_York')).toBe(utc('2026-07-05T02:30:00Z'))
  })

  it('takes the first of a time that comes twice, and an hour on for one that never comes', () => {
    // clocks in London go back at 2:00 on 25 October 2026 and forward at 1:00 on 29 March 2026
    expect(clockToUtc({ year: 2026, month: 10, day: 25, hour: 1, minute: 30 }, 'Europe/London')).toBe(utc('2026-10-25T00:30:00Z'))
    expect(clockToUtc({ year: 2026, month: 3, day: 29, hour: 1, minute: 30 }, 'Europe/London')).toBe(utc('2026-03-29T01:30:00Z'))
  })

  it('works out the sidereal time (Meeus, examples 12.a and 12.b)', () => {
    expect(julianDay(utc('1987-04-10T00:00:00Z'))).toBeCloseTo(2446895.5, 6)
    expect(siderealTime(julianDay(utc('1987-04-10T00:00:00Z')), 0)).toBeCloseTo(197.693195, 4)
    expect(siderealTime(julianDay(utc('1987-04-10T19:21:00Z')), 0)).toBeCloseTo(128.7378734, 4)
    expect(siderealTime(julianDay(utc('1987-04-10T19:21:00Z')), -77.0656)).toBeCloseTo(128.7378734 - 77.0656, 4)
  })
})

describe('the sky from a place', () => {
  it('turns a position to the horizon (Meeus, example 13.b)', () => {
    // Venus from Washington, at an hour angle of 64.352133 degrees; Meeus gives azimuth 68.0337 from the south
    const h = horizontal(347.3193375, -6.719892, 347.3193375 + 64.352133, 38.921389)
    expect(h.alt).toBeCloseTo(15.1249, 3)
    expect(h.az).toBeCloseTo(68.0337 + 180, 3)
  })

  it('agrees with a planetarium program (PyEphem 4.2) to well within a tenth of a degree', () => {
    // apparent positions without refraction, from PyEphem, which also allows for nutation and aberration
    const cases: [string, number, number, [string, number, number][]][] = [
      [
        '2026-12-18T10:00:00Z',
        -33.87,
        151.21,
        [
          ['Sirius', 22.853, 95.373],
          ['Canopus', 39.244, 133.545],
          ['Rigel', 36.837, 73.205],
          ['Betelgeuse', 19.165, 66.562],
          ['Achernar', 66.641, 184.879],
          ['Aldebaran', 26.139, 44.611],
          ['Vega', -33.896, 297.281],
          ['Polaris', -33.284, 0.24]
        ]
      ],
      [
        '1950-01-01T19:00:00Z',
        50.08,
        14.44,
        [
          ['Sirius', 4.785, 123.256],
          ['Canopus', -22.889, 147.178],
          ['Rigel', 23.082, 138.815],
          ['Betelgeuse', 31.739, 120.213],
          ['Achernar', -18.412, 189.16],
          ['Aldebaran', 49.494, 136.156],
          ['Vega', 12.619, 317.029],
          ['Polaris', 51.02, 359.652]
        ]
      ]
    ]
    const byName = new Map(Object.entries(CATALOGUE.names).map(([i, n]) => [n, Number(i)]))
    for (const [when, lat, lon, stars] of cases) {
      const jd = julianDay(utc(when))
      const lst = siderealTime(jd, lon)
      const toDate = precession(jd)
      for (const [name, alt, az] of stars) {
        const i = byName.get(name)!
        const [ra, dec] = toDate(CATALOGUE.stars[i * 3], CATALOGUE.stars[i * 3 + 1])
        const h = horizontal(ra, dec, lst, lat)
        expect(Math.abs(h.alt - alt)).toBeLessThan(0.03)
        // azimuth near the pole moves fast with any error, so it is compared as a distance on the sky
        expect(Math.abs(((h.az - az + 540) % 360) - 180) * Math.cos((alt * Math.PI) / 180)).toBeLessThan(0.03)
      }
    }
  })

  it('flattens the sky with the zenith in the middle, north up and east on the left', () => {
    expect(project({ alt: 90, az: 0 }, 100, 'stereographic')).toEqual({ x: -0, y: -0 })
    const north = project({ alt: 0, az: 0 }, 100, 'stereographic')
    expect(north.x).toBeCloseTo(0, 9)
    expect(north.y).toBeCloseTo(-100, 9)
    expect(project({ alt: 0, az: 90 }, 100, 'stereographic').x).toBeCloseTo(-100, 9)
    expect(project({ alt: 45, az: 180 }, 100, 'equidistant').y).toBeCloseTo(50, 9)
    expect(project({ alt: 45, az: 180 }, 100, 'stereographic').y).toBeCloseTo(100 * Math.tan(Math.PI / 8), 9)
  })
})

describe('the catalogue', () => {
  it('holds the stars to magnitude 6.5, brightest first, and the lines of the 88 constellations', () => {
    const n = CATALOGUE.stars.length / 3
    expect(n).toBeGreaterThan(8500)
    expect(CATALOGUE.names['0']).toBe('Sirius')
    for (let i = 1; i < n; i++) expect(CATALOGUE.stars[i * 3 + 2]).toBeGreaterThanOrEqual(CATALOGUE.stars[(i - 1) * 3 + 2])
    expect(starsTo(CATALOGUE, -5)).toBe(0)
    expect(starsTo(CATALOGUE, 1.5)).toBe(24)
    expect(starsTo(CATALOGUE, 99)).toBe(n)
    expect(new Set(CATALOGUE.lines.map(([c]) => c))).toEqual(new Set(Object.keys(CONSTELLATIONS)))
    expect(CATALOGUE.lines.every(([, run]) => run.every((i) => Number.isInteger(i) && i >= 0 && i < n))).toBe(true)
  })

  it('has places with known time zones', () => {
    expect(PLACES.length).toBeGreaterThan(100)
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length)
    expect(PLACES.every((p) => knownZone(p.zone) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)).toBe(true)
    expect(homePlace('Europe/Prague').name).toBe('Prague')
    expect(homePlace('Nowhere/Atlantis').name).toBe('Sydney')
    expect(describeLatLon(-33.87, 151.21)).toBe('33.87° S, 151.21° E')
  })
})

describe('the chart', () => {
  it('sizes stars by brightness between the smallest and the largest dot', () => {
    expect(starSize(5, 5, 0.35, 3)).toBeCloseTo(0.35, 9)
    expect(starSize(-1.46, 5, 0.35, 3)).toBeCloseTo(3, 9)
    expect(starSize(2, 5, 0.35, 3)).toBeLessThan(starSize(1, 5, 0.35, 3))
  })

  it('draws the stars above the horizon, inside the ring', () => {
    const map = starMap(SYDNEY, null)
    // about half the stars to magnitude 5 are up at any time
    expect(map.stars).toBeGreaterThan(starsTo(CATALOGUE, 5) * 0.35)
    expect(map.stars).toBeLessThan(starsTo(CATALOGUE, 5) * 0.65)
    expect(map.constellations).toBeGreaterThan(30)
    const b = regionBounds(paths(map.group, 'engrave').flatMap((n) => (n.type === 'path' ? regionOf(n.subpaths) : [])))!
    expect(b.width).toBeCloseTo(200, 0)
    expect(map.page.width).toBeCloseTo(204, 0)
    expect(paths(map.group, 'cut')).toEqual([])
  })

  it('draws more stars to a fainter limit, and none of the lines when they are off', () => {
    const few = starMap({ ...SYDNEY, faintest: 3, lines: null }, null)
    const many = starMap({ ...SYDNEY, faintest: 5.5, lines: null }, null)
    expect(many.stars).toBeGreaterThan(few.stars * 4)
    expect(few.constellations).toBe(0)
    expect(inkArea(starMap(SYDNEY, null).group)).toBeGreaterThan(inkArea(starMap({ ...SYDNEY, lines: null }, null).group))
  })

  it('engraves the sky round the stars when asked', () => {
    const stars = inkArea(starMap(SYDNEY, null).group)
    const sky = inkArea(starMap({ ...SYDNEY, engrave: 'sky' }, null).group)
    expect(sky).toBeGreaterThan(stars * 5)
    // the whole disc but the stars, lines and the bare line inside the ring
    expect(sky).toBeLessThan(Math.PI * 100 * 100)
  })

  it('writes names, the four points and the text, and cuts round it all', () => {
    const plain = starMap({ ...SYDNEY, cut: { shape: 'rectangle', margin: 4 } }, boxes)
    const full = starMap(
      { ...SYDNEY, constellationNames: 2.5, starNames: 2, cardinal: 4, text: { lines: ['THE NIGHT SKY', '', 'SYDNEY'], capHeight: 5 }, cut: { shape: 'rectangle', margin: 4 } },
      boxes
    )
    expect(full.page.height).toBeGreaterThan(plain.page.height + 25)
    expect(inkArea(full.group)).toBeGreaterThan(inkArea(plain.group))
    expect(paths(full.group, 'cut').length).toBe(1)
    expect(full.warnings).toEqual([])
    const round = starMap({ ...SYDNEY, cardinal: 4, text: { lines: ['SYDNEY'], capHeight: 5 }, cut: { shape: 'circle', margin: 3 } }, boxes)
    expect(round.warnings.length).toBe(1)
    expect(NAMED_BRIGHTER_THAN).toBe(1.5)
  })

  it('refuses what cannot be drawn', () => {
    expect(() => starMap({ ...SYDNEY, latitude: 95 }, null)).toThrow(/latitude/)
    expect(() => starMap({ ...SYDNEY, diameter: 20, ring: 5 }, null)).toThrow(/too small/)
    expect(() => starMap({ ...SYDNEY, smallest: 2, largest: 1 }, null)).toThrow(/largest/)
  })
})
