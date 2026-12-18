/**
 * The star chart as artwork: stars as filled dots sized by brightness,
 * constellation lines that stop short of the stars, names, the ring of the
 * horizon with N, E, S and W, and lines of text underneath. Everything that is
 * engraved is one shape, so nothing overlaps in the file.
 *
 * Engrave the stars (light stars on dark material come out light, which suits
 * the subject), or engrave the sky round them, which leaves the stars as the
 * bare material.
 *
 * Millimetres, the middle of the chart at 0,0, y downward.
 */

import { type Subpath, mapSubpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, circle, grow, overlap, regionBounds, regionOf, strokeAll, subtract, unite } from '../shape/region'
import { cutStyle, engraveStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'
import { CATALOGUE, CONSTELLATIONS, type Catalogue, type Horizontal, type Projection, horizontal, precession, project, starsTo } from './sky'
import { julianDay, siderealTime } from './time'

/** A line of lettering at a size: its outlines with the baseline at y = 0, and how far its ink reaches left and right. */
export type Lettering = (text: string, capHeight: number) => { subpaths: Subpath[]; minX: number; maxX: number }

export interface StarMapOptions {
  utcMs: number
  latitude: number
  /** east of Greenwich positive */
  longitude: number
  /** across the chart, the ring included */
  diameter: number
  projection: Projection
  /** the faintest stars drawn */
  faintest: number
  /** dot sizes across: the faintest star drawn, and the brightest star of the sky */
  smallest: number
  largest: number
  /** the ring round the horizon; 0 for none */
  ring: number
  /** constellation lines, and how far they stop short of a star */
  lines: { width: number; gap: number } | null
  /** letter heights; null leaves them out */
  constellationNames: number | null
  starNames: number | null
  /** N, E, S and W outside the ring */
  cardinal: number | null
  /** lines of text under the chart */
  text: { lines: string[]; capHeight: number }
  engrave: 'stars' | 'sky'
  cut: { shape: 'circle' | 'rectangle'; margin: number } | null
}

export interface StarMap {
  group: FlatGroup
  page: Rect
  /** stars drawn, and constellations with a line drawn */
  stars: number
  constellations: number
  /** the sidereal time, degrees */
  sidereal: number
  warnings: string[]
}

/** Stars at least this bright can be named. */
export const NAMED_BRIGHTER_THAN = 1.5
/** Room round the saved artwork. */
export const PAGE_MARGIN = 2
/** The brightest star of the night sky, Sirius. */
const BRIGHTEST = -1.46

/** How wide a star's dot is: the faintest drawn get the smallest dot and Sirius the largest, the rest between, bright ones growing faster. */
export function starSize(magnitude: number, faintest: number, smallest: number, largest: number): number {
  const t = Math.max(0, Math.min(1, (faintest - magnitude) / (faintest - BRIGHTEST)))
  return smallest + (largest - smallest) * t ** 1.6
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

const meets = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

function moved(subpaths: Subpath[], dx: number, dy: number): Subpath[] {
  return subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + dx, y: p.y + dy })))
}

/** Throws, in words for the user, when the chart cannot be drawn. */
export function starMap(o: StarMapOptions, letter: Lettering | null, catalogue: Catalogue = CATALOGUE): StarMap {
  if (!(Math.abs(o.latitude) <= 90)) throw new Error('The latitude has to be between 90° south and 90° north.')
  if (!(Math.abs(o.longitude) <= 180)) throw new Error('The longitude has to be between 180° west and 180° east.')
  const outer = o.diameter / 2
  const radius = outer - Math.max(0, o.ring)
  if (!(radius >= 10)) throw new Error('The chart is too small for its ring. Make it larger or the ring thinner.')
  if (!(o.smallest > 0) || !(o.largest >= o.smallest)) throw new Error('The largest star has to be at least as large as the smallest.')

  const jd = julianDay(o.utcMs)
  const sidereal = siderealTime(jd, o.longitude)
  const toDate = precession(jd)
  const sky = new Map<number, Horizontal>()
  const where = (i: number): Horizontal => {
    let h = sky.get(i)
    if (!h) {
      const [ra, dec] = toDate(catalogue.stars[i * 3], catalogue.stars[i * 3 + 1])
      h = horizontal(ra, dec, sidereal, o.latitude)
      sky.set(i, h)
    }
    return h
  }
  const at = (i: number): { x: number; y: number } => project(where(i), radius, o.projection)
  const gap = o.lines?.gap ?? 0.5
  // what is drawn inside the ring keeps clear of it
  const inside = o.ring > 0 ? radius - gap : radius

  // the stars
  const count = starsTo(catalogue, o.faintest)
  const dotOf = new Map<number, number>()
  const dots: Region = []
  for (let i = 0; i < count; i++) {
    if (where(i).alt < 0) continue
    const p = at(i)
    const d = starSize(catalogue.stars[i * 3 + 2], o.faintest, o.smallest, o.largest)
    if (Math.hypot(p.x, p.y) - d / 2 >= inside) continue
    dotOf.set(i, d / 2)
    dots.push(circle(p.x, p.y, d / 2))
  }

  // the constellation lines, stopping short of the stars at either end
  const segments: { x: number; y: number }[][] = []
  const lined = new Set<string>()
  if (o.lines) {
    const done = new Set<string>()
    for (const [con, run] of catalogue.lines) {
      for (let k = 0; k + 1 < run.length; k++) {
        const [a, b] = [run[k], run[k + 1]]
        const key = a < b ? `${a}-${b}` : `${b}-${a}`
        if (a === b || done.has(key)) continue
        done.add(key)
        if (where(a).alt < 0 && where(b).alt < 0) continue
        const p = at(a)
        const q = at(b)
        const length = Math.hypot(q.x - p.x, q.y - p.y)
        const fromA = (dotOf.get(a) ?? 0) + o.lines.gap
        const fromB = (dotOf.get(b) ?? 0) + o.lines.gap
        if (length - fromA - fromB <= o.lines.width) continue
        const ux = (q.x - p.x) / length
        const uy = (q.y - p.y) / length
        segments.push([
          { x: p.x + ux * fromA, y: p.y + uy * fromA },
          { x: q.x - ux * fromB, y: q.y - uy * fromB }
        ])
        lined.add(con)
      }
    }
  }
  const disc: Region = [circle(0, 0, inside)]
  const lines = o.lines ? overlap(strokeAll(segments, false, o.lines.width, 'round', true), disc) : []
  // a constellation counts when some of its lines are on the chart
  let constellations = 0
  if (o.lines) {
    for (const con of lined) {
      const run = catalogue.lines.filter(([c]) => c === con).flatMap(([, r]) => r)
      if (run.some((i) => where(i).alt > 0 && Math.hypot(at(i).x, at(i).y) < inside)) constellations++
    }
  }

  // names, kept apart from each other and inside the ring; lines and stars give way round them
  const taken: Box[] = []
  const labels: Subpath[] = []
  const place = (text: string, height: number, x: number, baseline: number): boolean => {
    if (!letter) return false
    const set = letter(text, height)
    if (set.subpaths.length === 0) return false
    const box = { x0: x + set.minX - gap, y0: baseline - height - gap, x1: x + set.maxX + gap, y1: baseline + height * 0.3 + gap }
    const corners = [
      [box.x0, box.y0],
      [box.x1, box.y0],
      [box.x0, box.y1],
      [box.x1, box.y1]
    ]
    if (corners.some(([cx, cy]) => Math.hypot(cx, cy) > inside - 0.5) || taken.some((t) => meets(t, box))) return false
    taken.push(box)
    labels.push(...moved(set.subpaths, x, baseline))
    return true
  }
  if (o.starNames && letter) {
    for (let i = 0; i < count && catalogue.stars[i * 3 + 2] <= NAMED_BRIGHTER_THAN; i++) {
      const name = catalogue.names[String(i)]
      const r = dotOf.get(i)
      if (!name || r === undefined || where(i).alt < 2) continue
      const p = at(i)
      const h = o.starNames
      const width = letter(name, h)
      // to the right of the star, or else to its left
      if (!place(name, h, p.x + r + gap + 0.3 - width.minX, p.y + h / 2)) place(name, h, p.x - r - gap - 0.3 - width.maxX, p.y + h / 2)
    }
  }
  if (o.constellationNames && letter) {
    const h = o.constellationNames
    for (const con of Object.keys(CONSTELLATIONS)) {
      const stars = [...new Set(catalogue.lines.filter(([c]) => c === con).flatMap(([, r]) => r))].filter((i) => where(i).alt > 0)
      if (stars.length < 2) continue
      const ps = stars.map(at)
      const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length
      const cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
      const set = letter(CONSTELLATIONS[con], h)
      place(CONSTELLATIONS[con], h, cx - (set.minX + set.maxX) / 2, cy + h / 2)
    }
  }
  const lettering = labels.length > 0 ? regionOf(labels) : []
  let marks = unite(dots, lines)
  if (lettering.length > 0) marks = unite(subtract(marks, grow(lettering, gap)), lettering)
  marks = overlap(marks, disc)

  const ring: Region = o.ring > 0 ? subtract([circle(0, 0, outer)], [circle(0, 0, radius)]) : []
  // engraving the sky leaves the stars and lines bare, and a bare line keeps the sky off the ring
  const chart = o.engrave === 'stars' ? unite(marks, ring) : unite(subtract(disc, marks), ring)

  // N, E, S and W round the outside, and the lines of text under the chart
  const extra: Subpath[] = []
  let below = outer
  if (o.cardinal && letter) {
    const h = o.cardinal
    const off = outer + gap + 0.8
    const put = (text: string, x: number, y: number, align: 'centre' | 'right' | 'left'): void => {
      const set = letter(text, h)
      const dx = align === 'centre' ? -(set.minX + set.maxX) / 2 : align === 'right' ? -set.maxX : -set.minX
      extra.push(...moved(set.subpaths, x + dx, y))
    }
    put('N', 0, -off, 'centre')
    put('S', 0, off + h, 'centre')
    // looking up, east is on the left
    put('E', -off, h / 2, 'right')
    put('W', off, h / 2, 'left')
    below = off + h
  }
  const written = o.text.lines.map((t) => t.trim())
  if (letter && written.some((t) => t)) {
    const h = o.text.capHeight
    let y = below + h * 1.6
    for (const t of written) {
      if (t) {
        const set = letter(t, h)
        extra.push(...moved(set.subpaths, -(set.minX + set.maxX) / 2, y))
      }
      y += h * 1.7
    }
  }
  const ink = extra.length > 0 ? unite(chart, regionOf(extra)) : chart

  const children: FlatNode[] = [{ type: 'group', id: 'engrave', label: 'Engrave', children: [{ type: 'path', subpaths: regionToCurves(ink), style: engraveStyle() }] }]
  const warnings: string[] = []
  let bounds = regionBounds(ink) ?? { x: -outer, y: -outer, width: 2 * outer, height: 2 * outer }
  if (o.cut) {
    let line: Region
    if (o.cut.shape === 'circle') {
      const reach = (o.cardinal && letter ? outer + gap + 0.8 + o.cardinal : outer) + o.cut.margin
      line = [circle(0, 0, reach)]
      if (written.some((t) => t)) warnings.push('The lines of text are outside the circle that is cut. Cut a rectangle, or leave the text out.')
    } else {
      const b = bounds
      const m = o.cut.margin
      line = grow(
        [
          [
            { x: b.x - m + 3, y: b.y - m + 3 },
            { x: b.x + b.width + m - 3, y: b.y - m + 3 },
            { x: b.x + b.width + m - 3, y: b.y + b.height + m - 3 },
            { x: b.x - m + 3, y: b.y + b.height + m - 3 }
          ]
        ],
        3
      )
    }
    children.push({ type: 'group', id: 'cut', label: 'Cut', children: [{ type: 'path', subpaths: regionToCurves(line), style: cutStyle() }] })
    bounds = regionBounds(unite(ink, line)) ?? bounds
  }
  return {
    group: { type: 'group', children },
    page: { x: bounds.x - PAGE_MARGIN, y: bounds.y - PAGE_MARGIN, width: bounds.width + 2 * PAGE_MARGIN, height: bounds.height + 2 * PAGE_MARGIN },
    stars: dotOf.size,
    constellations,
    sidereal,
    warnings
  }
}
