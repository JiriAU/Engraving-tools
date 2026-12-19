/**
 * A topographic map in layers: the land above each of a run of heights, cut
 * from one sheet each and stacked, the lowest a full base. Each layer has the
 * outline of the one above it scored on it, so the stack goes together by
 * eye, and its number scored where the next layer covers it.
 *
 * The map is in millimetres, y downward, its top left at 0, 0.
 */

import type { Pt } from '../bezier/cubic'
import { type Region, type Ring, circle, evenOddRegion, grow, overlap, piecesOf, regionArea, regionBounds, roomyPoint } from '../shape/region'
import { chain } from '../sliceform/mesh'
import type { Rect } from '../svg/types'
import type { ElevationGrid } from './terrain'

export type TopoFrame = 'rectangle' | 'circle'

export interface TopoOptions {
  /** sheets in the stack, the base included */
  layers: number
  frame: TopoFrame
  /** across, in mm; a circle is as tall as it is wide */
  width: number
  height: number
  /** of one sheet */
  thickness: number
  /** passes of smoothing over the heights, to calm small bumps */
  smooth: number
  /** islands and lakes smaller than this, in mm², are left out */
  smallest: number
  /** heights to stack between; null for the lowest and highest of the area */
  lowest: number | null
  highest: number | null
  kerf: number
}

export interface TopoLayer {
  /** the height it stands for, in metres */
  level: number
  /** the land at or above that height, clipped to the frame */
  region: Region
  /** cut line, grown by half the kerf */
  cut: Region
  /** the outline of the layer above, scored as a guide */
  guide: Region
  /** where its number goes: under the layer above, so it is hidden when stacked */
  label: Pt | null
}

export interface TopoMap {
  frame: Region
  bounds: Rect
  layers: TopoLayer[]
  /** metres of height each layer stands for */
  interval: number
  low: number
  high: number
  /** how many times higher the stack is than the land at the map's scale */
  exaggeration: number
  /** metres on the ground to one millimetre */
  scale: number
  warnings: string[]
}

/** Smooth the heights by averaging each with its neighbours, `passes` times. */
export function smoothGrid(grid: ElevationGrid, passes: number): Float32Array {
  const { nx, ny } = grid
  let a = Float32Array.from(grid.values)
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(a.length)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        let sum = 0
        let n = 0
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
            const v = a[jj * nx + ii]
            if (Number.isNaN(v)) continue
            sum += v
            n++
          }
        b[j * nx + i] = n ? sum / n : NaN
      }
    a = b
  }
  return a
}

/**
 * The area where the heights are at or above `level`, as a region in the
 * map's millimetres (marching squares, the grid spread over `width` by
 * `height`). Outside the grid counts as low, so every outline closes.
 */
export function contourRegion(values: Float32Array, nx: number, ny: number, level: number, width: number, height: number): Region {
  const cx = width / (nx - 1)
  const cy = height / (ny - 1)
  // one row and column of low ground round the grid
  const W = nx + 2
  const H = ny + 2
  const f = (i: number, j: number): number => {
    if (i <= 0 || j <= 0 || i >= W - 1 || j >= H - 1) return -1
    const v = values[(j - 1) * nx + (i - 1)] - level
    // nudge exact hits so no crossing lands on a corner
    return Number.isNaN(v) ? -1 : v === 0 ? 1e-6 : v
  }
  const X = (i: number): number => (i - 1) * cx
  const Y = (j: number): number => (j - 1) * cy
  const onH = (i: number, j: number): Pt => {
    const a = f(i, j)
    const b = f(i + 1, j)
    return { x: X(i) + (cx * a) / (a - b), y: Y(j) }
  }
  const onV = (i: number, j: number): Pt => {
    const a = f(i, j)
    const b = f(i, j + 1)
    return { x: X(i), y: Y(j) + (cy * a) / (a - b) }
  }
  const segments: [Pt, Pt][] = []
  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const a = f(i, j) >= 0
      const b = f(i + 1, j) >= 0
      const c = f(i + 1, j + 1) >= 0
      const d = f(i, j + 1) >= 0
      const k = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0)
      if (k === 0 || k === 15) continue
      const top = onH(i, j)
      const bottom = onH(i, j + 1)
      const left = onV(i, j)
      const right = onV(i + 1, j)
      // the saddles are split by the middle's height
      const mid = (f(i, j) + f(i + 1, j) + f(i + 1, j + 1) + f(i, j + 1)) / 4 >= 0
      switch (k) {
        case 1:
        case 14:
          segments.push([left, top])
          break
        case 2:
        case 13:
          segments.push([top, right])
          break
        case 3:
        case 12:
          segments.push([left, right])
          break
        case 4:
        case 11:
          segments.push([right, bottom])
          break
        case 6:
        case 9:
          segments.push([top, bottom])
          break
        case 7:
        case 8:
          segments.push([left, bottom])
          break
        case 5:
          if (mid) segments.push([left, bottom], [top, right])
          else segments.push([left, top], [right, bottom])
          break
        case 10:
          if (mid) segments.push([left, top], [right, bottom])
          else segments.push([left, bottom], [top, right])
          break
      }
    }
  }
  return evenOddRegion(chain(segments, 1e-7).rings)
}

/** Islands and lakes smaller than `smallest` left out. */
function tidy(region: Region, smallest: number): Region {
  const kept: Ring[] = []
  for (const piece of piecesOf(region)) {
    if (regionArea([piece[0]]) < smallest) continue
    kept.push(piece[0], ...piece.slice(1).filter((hole) => regionArea([hole]) >= smallest))
  }
  return evenOddRegion(kept)
}

export function makeTopoMap(grid: ElevationGrid, o: TopoOptions): TopoMap {
  if (grid.nx < 3 || grid.ny < 3) throw new Error('There are too few heights to draw from.')
  const layers = Math.round(o.layers)
  if (layers < 2 || layers > 40) throw new Error('A topographic map has 2 to 40 layers.')
  const width = o.width
  const height = o.frame === 'circle' ? o.width : o.height
  if (!(width > 0 && height > 0)) throw new Error('Give the map a size.')
  const warnings: string[] = []
  const values = smoothGrid(grid, Math.max(0, Math.round(o.smooth)))
  let low = Infinity
  let high = -Infinity
  let missing = 0
  for (const v of values) {
    if (Number.isNaN(v)) missing++
    else {
      low = Math.min(low, v)
      high = Math.max(high, v)
    }
  }
  if (!Number.isFinite(low)) throw new Error('No heights were found for this area.')
  if (missing > values.length * 0.01) warnings.push('Part of the area has no heights: it is drawn as low ground.')
  if (o.lowest !== null) low = o.lowest
  if (o.highest !== null) high = o.highest
  if (!(high > low)) throw new Error('The highest height has to be above the lowest.')
  const interval = (high - low) / layers

  const frame: Region =
    o.frame === 'circle'
      ? [circle(width / 2, width / 2, width / 2, 0.02)]
      : [
          [
            { x: 0, y: 0 },
            { x: width, y: 0 },
            { x: width, y: height },
            { x: 0, y: height }
          ]
        ]
  const smallest = Math.max(0, o.smallest)
  const regions: Region[] = [frame]
  for (let k = 1; k < layers; k++) {
    const land = contourRegion(values, grid.nx, grid.ny, low + k * interval, width, height)
    regions.push(tidy(overlap(land, frame), smallest))
  }
  // a layer may only stand on the one under it: trim any land the one below lacks (from tidying)
  for (let k = 2; k < regions.length; k++) regions[k] = overlap(regions[k], regions[k - 1])

  const out: TopoLayer[] = regions.map((region, k) => {
    const above = regions[k + 1] ?? []
    // the number goes where the layer above covers this one, away from its edges
    const label = regionArea(above) > 0 ? roomyPoint(grow(above, -1), 3) : roomyPoint(region, 3)
    return { level: low + k * interval, region, cut: grow(region, o.kerf / 2), guide: above, label }
  })
  for (let k = 1; k < out.length; k++) if (regionArea(out[k].region) <= 0) warnings.push(`Layer ${k + 1} is empty: the land does not reach ${Math.round(out[k].level)} m.`)

  const mmPerMetre = width / grid.across
  const exaggeration = o.thickness / interval / mmPerMetre
  if (exaggeration > 30) warnings.push('The stack is far steeper than the land: use fewer layers or thinner sheets for a truer shape.')
  if (exaggeration < 1) warnings.push('The stack is flatter than the land itself.')
  const tiny = out.slice(1).some((l) => piecesOf(l.region).some((p) => regionArea(p) < 20))
  if (tiny) warnings.push('Some layers have small pieces: glue them on their scored places.')
  return { frame, bounds: regionBounds(frame)!, layers: out, interval, low, high, exaggeration, scale: 1 / mmPerMetre, warnings: [...new Set(warnings)] }
}

/** Heights made up for trying the tool offline: a ridge, a peak and a valley. */
export function sampleHills(nx = 160, ny = 120, across = 4000, down = 3000): ElevationGrid {
  const values = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = (i / (nx - 1)) * across
      const y = (j / (ny - 1)) * down
      const peak = 420 * Math.exp(-((x - 2600) ** 2 + (y - 1200) ** 2) / (2 * 650 ** 2))
      const ridge = 260 * Math.exp(-((y - 0.35 * x - 1500) ** 2) / (2 * 380 ** 2)) * (0.6 + 0.4 * Math.sin(x / 500))
      const valley = -90 * Math.exp(-((x - 900) ** 2) / (2 * 300 ** 2))
      values[j * nx + i] = 120 + peak + ridge + valley + 25 * Math.sin(x / 210) * Math.cos(y / 260)
    }
  return { nx, ny, values, across, down }
}

