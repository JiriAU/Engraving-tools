/**
 * A made-up town, in the form an Overpass server answers in, so the street
 * map can be tried without the internet: a grid of streets, a main road and a
 * railway across it, a river, a lake and a park.
 */

import type { LatLon } from './osm'

export function sampleTown(centre: LatLon, radius = 1000): string {
  const mLat = 1 / 111_320
  const mLon = 1 / (111_320 * Math.cos((centre.lat * Math.PI) / 180))
  const at = (x: number, y: number): LatLon => ({ lat: +(centre.lat + y * mLat).toFixed(7), lon: +(centre.lon + x * mLon).toFixed(7) })
  const elements: unknown[] = []
  const way = (tags: Record<string, string>, pts: [number, number][]): void => {
    elements.push({ type: 'way', id: elements.length + 1, tags, geometry: pts.map(([x, y]) => at(x, y)) })
  }
  const r = radius * 1.2
  // a grid of streets, a little crooked, every 120 m
  for (let k = -Math.floor(r / 120); k <= Math.floor(r / 120); k++) {
    const d = k * 120
    const bend = (v: number): number => Math.sin(v / 300 + k) * 12
    const along: [number, number][] = []
    const across: [number, number][] = []
    for (let v = -r; v <= r; v += 60) {
      along.push([v, d + bend(v)])
      across.push([d + bend(v), v])
    }
    way({ highway: k % 4 === 0 ? 'secondary' : 'residential' }, along)
    way({ highway: k % 4 === 0 ? 'tertiary' : 'residential' }, across)
  }
  // lanes inside some blocks
  for (let i = -3; i <= 3; i++) way({ highway: 'service' }, [[i * 120 + 60, -50], [i * 120 + 60, 50]])
  way({ highway: 'primary' }, [[-r, -r * 0.7], [0, -40], [r, r * 0.6]])
  way({ highway: 'motorway' }, [[-r, r * 0.85], [r, r * 0.75]])
  way({ railway: 'rail' }, [[-r, -r * 0.3], [r, -r * 0.45]])
  const river: [number, number][] = []
  for (let v = -r; v <= r; v += 40) river.push([v * 0.4 + Math.sin(v / 200) * 120 + 380, v])
  way({ waterway: 'river' }, river)
  const lake: [number, number][] = []
  for (let i = 0; i <= 36; i++) {
    const t = (i / 36) * 2 * Math.PI
    lake.push([-420 + Math.cos(t) * 140, 360 + Math.sin(t) * 90 + Math.sin(3 * t) * 15])
  }
  lake[lake.length - 1] = lake[0]
  way({ natural: 'water' }, lake)
  way({ leisure: 'park' }, [[-240, -240], [-130, -240], [-130, -130], [-240, -130], [-240, -240]])
  return JSON.stringify({ version: 0.6, generator: 'Laser Tools sample town', elements })
}
