/**
 * A street map for engraving: OpenStreetMap streets round a place, main roads
 * wider, clipped to a circle, a rectangle, a heart or an outline of one's
 * own. Water and parks can be filled areas. Either the streets are engraved,
 * or they are left standing and the ground round them is engraved.
 *
 * Sizes on the map are millimetres, y downward, the map's top left at 0, 0.
 */

import type { Pt } from '../bezier/cubic'
import { type Region, type Ring, circle, evenOddRegion, grow, overlap, regionArea, regionBounds, strokeAll, subtract, unite } from '../shape/region'
import type { Rect } from '../svg/types'
import { type LatLon, type MapData, ROAD_CLASSES, type RoadClass } from './osm'

export type MapShape = 'circle' | 'rectangle' | 'heart' | 'outline'
export type MapMode = 'streets' | 'ground'

export interface StreetMapOptions {
  centre: LatLon
  /** metres from the centre to the map's left and right edges */
  radius: number
  shape: MapShape
  /** across, in mm */
  width: number
  /** top to bottom, for a rectangle */
  height: number
  /** an outline of one's own, any size: it is fitted to the width */
  outline: Region | null
  /** line width of each kind of street in mm; 0 leaves it out */
  widths: Record<RoadClass, number>
  river: number
  rail: number
  water: boolean
  parks: boolean
  mode: MapMode
  /** a ring engraved round the inside of the edge; 0 for none */
  border: number
}

export const STREET_WIDTHS: Record<RoadClass, number> = { motorway: 1.4, primary: 1.1, secondary: 0.8, street: 0.55, minor: 0.35, path: 0 }

export interface StreetMap {
  /** the map's outline, to cut */
  shape: Region
  /** engraved: the streets (or the ground round them), rivers, railways and the border */
  engrave: Region
  /** engraved as separate layers, so they can be lighter */
  water: Region
  parks: Region
  bounds: Rect
  /** metres on the ground to one millimetre of map */
  scale: number
  warnings: string[]
}

function heartRing(width: number): Ring {
  const pts: Ring = []
  for (let i = 0; i < 240; i++) {
    const t = (i / 240) * 2 * Math.PI
    pts.push({ x: 16 * Math.sin(t) ** 3, y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) })
  }
  const b = regionBounds([pts])!
  const k = width / b.width
  return pts.map((p) => ({ x: (p.x - b.x) * k, y: (p.y - b.y) * k }))
}

/** The map's outline, its top left at 0, 0. */
export function mapOutline(o: Pick<StreetMapOptions, 'shape' | 'width' | 'height' | 'outline'>): Region {
  const w = o.width
  if (o.shape === 'circle') return [circle(w / 2, w / 2, w / 2, 0.02)]
  if (o.shape === 'heart') return [heartRing(w)]
  if (o.shape === 'outline') {
    const b = o.outline ? regionBounds(o.outline) : null
    if (!o.outline || !b || regionArea(o.outline) <= 0) throw new Error('Open an SVG file with the outline to fill with the map.')
    const k = w / b.width
    return o.outline.map((ring) => ring.map((p) => ({ x: (p.x - b.x) * k, y: (p.y - b.y) * k })))
  }
  return [
    [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: o.height },
      { x: 0, y: o.height }
    ]
  ]
}

/** From latitude and longitude to the map's millimetres, the centre in the middle of `frame`. */
export function projection(centre: LatLon, mmPerMetre: number, frame: Rect): (p: LatLon) => Pt {
  const kx = 111_320 * Math.cos((centre.lat * Math.PI) / 180) * mmPerMetre
  const ky = 111_320 * mmPerMetre
  const cx = frame.x + frame.width / 2
  const cy = frame.y + frame.height / 2
  return (p) => ({ x: cx + (p.lon - centre.lon) * kx, y: cy - (p.lat - centre.lat) * ky })
}

/** Only lines with a point near the frame, to keep the work down. */
function near(lines: Pt[][], frame: Rect, reach: number): Pt[][] {
  const x0 = frame.x - reach
  const y0 = frame.y - reach
  const x1 = frame.x + frame.width + reach
  const y1 = frame.y + frame.height + reach
  return lines.filter((line) => {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of line) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    return maxX >= x0 && minX <= x1 && maxY >= y0 && minY <= y1
  })
}

export function makeStreetMap(data: MapData, o: StreetMapOptions): StreetMap {
  if (!(o.width > 0) || (o.shape === 'rectangle' && !(o.height > 0))) throw new Error('Give the map a size.')
  if (!(o.radius > 0)) throw new Error('Give the area of the map.')
  const warnings: string[] = []
  const shape = mapOutline(o)
  const frame = regionBounds(shape)!
  const mmPerMetre = o.width / 2 / o.radius
  const at = projection(o.centre, mmPerMetre, frame)
  const fine = 0.01
  const reach = 5

  // the streets, each kind at its width
  const strokes: Region[] = []
  for (const cls of ROAD_CLASSES) {
    const w = o.widths[cls]
    if (!(w > 0)) continue
    const lines = near(
      data.roads.filter((r) => r.cls === cls).map((r) => r.line.map(at)),
      frame,
      reach
    )
    if (lines.length) strokes.push(strokeAll(lines, false, w, 'round', true, fine))
  }
  if (o.river > 0) {
    const lines = near(data.rivers.map((l) => l.map(at)), frame, reach)
    if (lines.length) strokes.push(strokeAll(lines, false, o.river, 'round', true, fine))
  }
  if (o.rail > 0) {
    const lines = near(data.rail.map((l) => l.map(at)), frame, reach)
    if (lines.length) strokes.push(strokeAll(lines, false, o.rail, 'round', true, fine))
  }
  const inner = o.border > 0 ? grow(shape, -o.border) : shape
  const lines = overlap(unite(...strokes), inner)
  const water = o.water ? overlap(evenOddRegion(near(data.water.map((r) => r.map(at)), frame, reach)), inner) : []
  const parks = o.parks ? subtract(overlap(evenOddRegion(near(data.parks.map((r) => r.map(at)), frame, reach)), inner), water) : []
  const ring = o.border > 0 ? subtract(shape, inner) : []

  let engrave: Region
  let waterOut = water
  let parksOut = parks
  if (o.mode === 'ground') {
    // the streets stand: the ground between them is engraved, water and parks with it
    engrave = unite(subtract(inner, unite(lines, water, parks)), ring)
    waterOut = []
    parksOut = []
  } else engrave = unite(lines, ring)

  if (regionArea(lines) <= 0) warnings.push('No streets fall inside the map: look at the place and the area.')
  const thinnest = Math.min(...ROAD_CLASSES.map((c) => o.widths[c]).filter((w) => w > 0))
  if (o.mode === 'ground' && thinnest < 0.3) warnings.push('Streets under 0.3 mm wide may burn away when the ground round them is engraved.')
  if (mmPerMetre * 1000 < 15 && o.widths.minor > 0) warnings.push('At this scale the small streets crowd together: leave them out or make the map larger.')
  return { shape, engrave, water: waterOut, parks: parksOut, bounds: frame, scale: 1 / mmPerMetre, warnings }
}
