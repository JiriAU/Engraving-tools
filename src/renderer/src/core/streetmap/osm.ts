/**
 * OpenStreetMap data for a street map: the question put to an Overpass
 * server for a box round a place, and its answer read into streets, water,
 * parks and railways as lines of latitude and longitude.
 *
 * OpenStreetMap data is under the Open Database Licence: anything made from
 * it must say "© OpenStreetMap contributors" (OSM_CREDIT).
 */

export const OSM_CREDIT = '© OpenStreetMap contributors'
export const OSM_LICENCE = 'Map data from OpenStreetMap, available under the Open Database Licence (ODbL): openstreetmap.org/copyright'

export interface LatLon {
  lat: number
  lon: number
}

export interface Box {
  south: number
  west: number
  north: number
  east: number
}

/** Kinds of street, from the widest down. */
export type RoadClass = 'motorway' | 'primary' | 'secondary' | 'street' | 'minor' | 'path'
export const ROAD_CLASSES: RoadClass[] = ['motorway', 'primary', 'secondary', 'street', 'minor', 'path']

const HIGHWAY: Record<string, RoadClass> = {
  motorway: 'motorway',
  motorway_link: 'motorway',
  trunk: 'motorway',
  trunk_link: 'motorway',
  primary: 'primary',
  primary_link: 'primary',
  secondary: 'secondary',
  secondary_link: 'secondary',
  tertiary: 'secondary',
  tertiary_link: 'secondary',
  residential: 'street',
  unclassified: 'street',
  living_street: 'street',
  road: 'street',
  pedestrian: 'street',
  service: 'minor',
  track: 'minor',
  busway: 'minor',
  footway: 'path',
  path: 'path',
  cycleway: 'path',
  steps: 'path',
  bridleway: 'path'
}

export interface MapData {
  roads: { cls: RoadClass; line: LatLon[] }[]
  /** rivers and canals as lines */
  rivers: LatLon[][]
  /** lakes, ponds and wide rivers as areas: rings, holes among them, filled even-odd */
  water: LatLon[][]
  parks: LatLon[][]
  rail: LatLon[][]
}

/** A box round a place, `radius` metres each way. */
export function boxAround(centre: LatLon, radius: number): Box {
  const dLat = radius / 111_320
  const dLon = radius / (111_320 * Math.max(0.01, Math.cos((centre.lat * Math.PI) / 180)))
  return { south: centre.lat - dLat, west: centre.lon - dLon, north: centre.lat + dLat, east: centre.lon + dLon }
}

export { overpassQuery } from '../../../../shared/map'

interface OverpassWay {
  type: 'way'
  tags?: Record<string, string>
  geometry?: (LatLon | null)[]
}
interface OverpassRelation {
  type: 'relation'
  tags?: Record<string, string>
  members?: { type: string; role: string; geometry?: (LatLon | null)[] }[]
}

const points = (g: (LatLon | null)[] | undefined): LatLon[] => (g ?? []).filter((p): p is LatLon => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
const closed = (line: LatLon[]): boolean => line.length >= 4 && line[0].lat === line[line.length - 1].lat && line[0].lon === line[line.length - 1].lon

/** Join the member lines of a multipolygon end to end into closed rings. */
export function joinRings(lines: LatLon[][]): LatLon[][] {
  const same = (a: LatLon, b: LatLon): boolean => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9
  const open = lines.filter((l) => l.length >= 2).map((l) => [...l])
  const rings: LatLon[][] = []
  while (open.length) {
    let ring = open.shift()!
    let grew = true
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false
      for (let i = 0; i < open.length; i++) {
        const l = open[i]
        const end = ring[ring.length - 1]
        if (same(end, l[0])) ring = ring.concat(l.slice(1))
        else if (same(end, l[l.length - 1])) ring = ring.concat([...l].reverse().slice(1))
        else continue
        open.splice(i, 1)
        grew = true
        break
      }
    }
    // a ring the box cut open is closed straight across
    if (ring.length >= 3) rings.push(ring)
  }
  return rings
}

/** Read an Overpass answer (JSON with geometry). Throws a readable message on anything else. */
export function parseOverpass(text: string): MapData {
  let json: { elements?: unknown[] }
  try {
    json = JSON.parse(text) as { elements?: unknown[] }
  } catch {
    throw new Error('That is not map data from an Overpass server (JSON was expected).')
  }
  if (!json || !Array.isArray(json.elements)) throw new Error('That is not map data from an Overpass server: it has no elements.')
  const data: MapData = { roads: [], rivers: [], water: [], parks: [], rail: [] }
  for (const e of json.elements as (OverpassWay | OverpassRelation)[]) {
    const tags = e.tags ?? {}
    if (e.type === 'way') {
      const line = points(e.geometry)
      if (line.length < 2) continue
      const cls = tags.highway ? HIGHWAY[tags.highway] : undefined
      if (cls && tags.area !== 'yes') data.roads.push({ cls, line })
      else if (tags.natural === 'water' || tags.waterway === 'riverbank') {
        if (closed(line)) data.water.push(line)
      } else if (tags.waterway) data.rivers.push(line)
      else if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.landuse) {
        if (closed(line)) data.parks.push(line)
      } else if (tags.railway === 'rail' && tags.service === undefined) data.rail.push(line)
    } else if (e.type === 'relation' && tags.natural === 'water') {
      const lines = (e.members ?? []).filter((m) => m.type === 'way').map((m) => points(m.geometry))
      data.water.push(...joinRings(lines))
    }
  }
  return data
}

/** How many things the data holds, to tell the user. */
export function countOf(data: MapData): number {
  return data.roads.length + data.rivers.length + data.water.length + data.parks.length + data.rail.length
}
