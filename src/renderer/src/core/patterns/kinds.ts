/**
 * The eight kinds of pattern. Each makes centre lines, dots or cells that fit
 * the sheet a whole number of times across, or that are worked out as if the
 * sheet were rolled up, so the left edge always continues at the right one.
 *
 * Nothing is drawn along the join itself: regular patterns sit a quarter of a
 * repeat off it, so no line has to be shared between the two edges.
 */

import type { Pt } from '../bezier/cubic'
import { hash01 } from '../random'
import { noise3 } from './noise'
import { type Site, cellsAround } from './polygons'
import type { ScaleProfile } from './scale'
import { type Draft, type DraftLine, MAX_SHAPES, type SheetPatternInput } from './types'

const SQRT3 = Math.sqrt(3)

function tooMany(count: number): void {
  if (count > MAX_SHAPES) {
    throw new Error(`That would be more than ${MAX_SHAPES.toLocaleString('en')} shapes. Make the size larger.`)
  }
}

/** Lines are curves cut into short pieces: this many pieces is more than can be drawn while one waits. */
function tooFine(pieces: number): void {
  if (pieces > 600000) throw new Error('That would be too many lines. Make the size larger, or put the rows further apart.')
}

/** How often a repeat of about this size fits across the sheet: always a whole number. */
export function repeatsAcross(width: number, size: number): number {
  return Math.max(1, Math.round(width / Math.max(size, 1e-6)))
}

/** The largest number that divides both. */
function shared(a: number, b: number): number {
  return b === 0 ? a : shared(b, a % b)
}

function odd(n: number): boolean {
  return ((n % 2) + 2) % 2 === 1
}

/** Rows of lines that all fit inside the sheet, spaced as near to the wanted distance as a whole number allows. */
function rowsOf(height: number, band: number, gap: number): number[] {
  const room = height - band
  if (!(room > 0)) return [height / 2]
  const count = Math.max(1, Math.round(room / Math.max(gap, 1e-6)) + 1)
  if (count === 1) return [height / 2]
  return Array.from({ length: count }, (_, j) => band / 2 + (room * j) / (count - 1))
}

function honeycomb(input: SheetPatternInput): Draft {
  const n = repeatsAcross(input.width, input.size)
  const a = input.width / n
  const corner = a / SQRT3
  const pitch = corner * 1.5
  const rows = Math.ceil(input.height / 2 / pitch) + 1
  tooMany(n * (2 * rows + 1))
  const cells: Pt[][] = []
  for (let j = -rows; j <= rows; j++) {
    const cy = input.height / 2 + j * pitch
    if (cy + corner <= 0 || cy - corner >= input.height) continue
    for (let i = -1; i <= n; i++) {
      const cx = (i + (odd(j) ? 0.75 : 0.25)) * a
      if (cx + a / 2 <= 0 || cx - a / 2 >= input.width) continue
      cells.push(Array.from({ length: 6 }, (_, k) => ({ x: cx + corner * Math.cos(((60 * k - 90) * Math.PI) / 180), y: cy + corner * Math.sin(((60 * k - 90) * Math.PI) / 180) })))
    }
  }
  return { lines: [], discs: [], cells, corners: 'round', repeats: n, count: cells.length }
}

function scales(input: SheetPatternInput): Draft {
  const n = repeatsAcross(input.width, input.size)
  const a = input.width / n
  const r = a / 2
  const rows = Math.ceil(input.height / r) + 1
  tooMany(n * rows)
  const steps = Math.max(12, Math.min(48, Math.ceil(r * 4)))
  const lines: DraftLine[] = []
  for (let j = -1; j <= rows; j++) {
    const cy = j * r
    if (cy >= input.height + input.line) continue
    for (let i = -1; i <= n; i++) {
      const cx = (i + (odd(j) ? 0.75 : 0.25)) * a
      // the lower half of a circle: each scale hangs from the row above it
      lines.push({ points: Array.from({ length: steps + 1 }, (_, s) => ({ x: cx + r * Math.cos((Math.PI * s) / steps), y: cy + r * Math.sin((Math.PI * s) / steps) })), closed: false, smooth: true })
    }
  }
  return { lines, discs: [], cells: null, corners: 'round', repeats: n, count: lines.length }
}

function waves(input: SheetPatternInput): Draft {
  const n = repeatsAcross(input.width, input.size)
  const ys = rowsOf(input.height, input.rise + input.line, input.gap)
  tooMany(ys.length)
  const perWave = Math.max(8, Math.min(32, Math.floor(6000 / n)))
  const total = n * perWave
  tooFine(total * ys.length)
  const variety = Math.min(1, Math.max(0, input.variety))
  const lines = ys.map((y0, j): DraftLine => {
    const phase = variety * 2 * Math.PI * hash01(input.seed, j, 0)
    const swells = 1 + Math.floor(hash01(input.seed, j, 1) * 3)
    const swellPhase = 2 * Math.PI * hash01(input.seed, j, 2)
    const points: Pt[] = []
    // one step past each edge, so the line runs off the sheet and is cut square at the join
    for (let k = -1; k <= total + 1; k++) {
      const turn = (2 * Math.PI * k) / total
      const swell = 1 - (variety * 0.6 * (1 + Math.sin(swells * turn + swellPhase))) / 2
      points.push({ x: (input.width * k) / total, y: y0 + (input.rise / 2) * swell * Math.sin(n * turn + phase) })
    }
    return { points, closed: false, smooth: true, row: y0 }
  })
  // rows that swell at their own pace no longer repeat with the waves
  return { lines, discs: [], cells: null, corners: 'round', repeats: variety > 0 ? 0 : n, count: lines.length }
}

function chevrons(input: SheetPatternInput): Draft {
  const n = repeatsAcross(input.width, input.size)
  const a = input.width / n
  const ys = rowsOf(input.height, input.rise + input.line * 2, input.gap)
  tooMany(ys.length)
  tooFine(2 * n * ys.length)
  const lines = ys.map((y0): DraftLine => {
    const points: Pt[] = []
    for (let k = -2; k <= 2 * n + 1; k++) points.push({ x: (k / 2 + 0.25) * a, y: y0 + (odd(k) ? 1 : -1) * (input.rise / 2) })
    return { points, closed: false, smooth: false, row: y0 }
  })
  return { lines, discs: [], cells: null, corners: 'pointed', repeats: n, count: lines.length }
}

function guilloche(input: SheetPatternInput): Draft {
  const n = repeatsAcross(input.width, input.size)
  const strands = Math.max(1, Math.min(24, Math.round(input.strands)))
  const ys = rowsOf(input.height, input.rise + input.line, input.gap)
  tooMany(ys.length * strands)
  const perWave = Math.max(8, Math.min(32, Math.floor(6000 / n)))
  const total = n * perWave
  tooFine(total * ys.length * strands)
  const variety = Math.min(1, Math.max(0, input.variety))
  // the band swells and narrows a whole number of times round, a few waves to each swelling
  const swells = Math.max(1, Math.round(n / 4))
  const lines: DraftLine[] = []
  for (const y0 of ys) {
    for (let s = 0; s < strands; s++) {
      const points: Pt[] = []
      for (let k = -1; k <= total + 1; k++) {
        const turn = (2 * Math.PI * k) / total
        const swell = 1 - (variety * 0.85 * (1 - Math.cos(swells * turn))) / 2
        points.push({ x: (input.width * k) / total, y: y0 + (input.rise / 2) * swell * Math.sin(n * turn + (2 * Math.PI * s) / strands) })
      }
      lines.push({ points, closed: false, smooth: true, row: y0 })
    }
  }
  return { lines, discs: [], cells: null, corners: 'round', repeats: variety > 0 ? shared(n, swells) : n, count: lines.length }
}

/**
 * Points in staggered rows, like the middles of a honeycomb, each moved a
 * little at random. For a tumbler the rows hold fewer points toward the narrow
 * end, which keeps the points the same distance apart on the tumbler.
 */
function scatter(input: SheetPatternInput, scale: ScaleProfile, from: number, to: number, limit: number, start = 0.25): Site[] {
  const sites: Site[] = []
  const variety = Math.min(1, Math.max(0, input.variety))
  let y = from
  for (let row = 0; y <= to; row++) {
    const k = input.even ? scale.at(y) : 1
    const n = repeatsAcross(input.width, input.size / k)
    const a = input.width / n
    const pitch = (a * SQRT3) / 2
    if (sites.length + n > limit) tooMany(limit + 1)
    for (let i = 0; i < n; i++) {
      const index = row * 8192 + i
      const x = (i + (odd(row) ? start + 0.5 : start) + (hash01(input.seed, index, 0) - 0.5) * variety * 0.9) * a
      sites.push({ x: ((x % input.width) + input.width) % input.width, y: y + (hash01(input.seed, index, 1) - 0.5) * variety * 0.9 * pitch, pitch: a })
    }
    y += pitch
  }
  return sites
}

function rowPitchAt(input: SheetPatternInput, scale: ScaleProfile, y: number): number {
  const k = input.even ? scale.at(y) : 1
  return ((input.width / repeatsAcross(input.width, input.size / k)) * SQRT3) / 2
}

function cells(input: SheetPatternInput, scale: ScaleProfile): Draft {
  const above = rowPitchAt(input, scale, 0)
  const below = rowPitchAt(input, scale, input.height)
  const sites = scatter(input, scale, -2.5 * above, input.height + 2.5 * below, MAX_SHAPES)
  const made = cellsAround(sites, input.width)
  const kept: Pt[][] = []
  for (const cell of made) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of cell) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    if (maxY <= 0 || minY >= input.height) continue
    kept.push(cell)
    // a cell that reaches over one edge of the sheet carries on at the other
    if (minX < 0) kept.push(cell.map((p) => ({ x: p.x + input.width, y: p.y })))
    if (maxX > input.width) kept.push(cell.map((p) => ({ x: p.x - input.width, y: p.y })))
  }
  const regular = input.variety <= 0 && (scale.flat || !input.even)
  return { lines: [], discs: [], cells: kept, corners: 'round', repeats: regular ? repeatsAcross(input.width, input.size) : 0, count: made.filter((c) => c.some((p) => p.y > 0 && p.y < input.height)).length }
}

function dots(input: SheetPatternInput, scale: ScaleProfile): Draft {
  const first = rowPitchAt(input, scale, 0) / 2
  // Every other row has a dot on the join itself, cut in two equal halves, and the rows between have
  // the join half-way between two dots. Off-centre, the join would shave thin slivers off the dots.
  const sites = scatter(input, scale, first, input.height - first, MAX_SHAPES, 0)
  // the rows are moved down together, so the room left over is shared between the top and the bottom
  const last = sites.reduce((m, s) => Math.max(m, s.y), first)
  const spare = Math.max(0, (input.height - last - first) / 2)
  const regular = input.variety <= 0 && (scale.flat || !input.even)
  return {
    lines: [],
    discs: sites.map((s) => ({ x: s.x, y: s.y + spare, size: 1 })),
    cells: null,
    corners: 'round',
    repeats: regular ? repeatsAcross(input.width, input.size) : 0,
    count: sites.length
  }
}

/**
 * Contour lines, as on a map of hills. The hills are smooth random noise read
 * on the surface of the rolled-up sheet: on a cylinder for flat work, and on
 * the tumbler's own shape when drawing for a tumbler.
 */
/** How wide a ring is where it is narrowest: the shorter side of the smallest box around it, turned any way. */
function narrowest(ring: Pt[]): number {
  let least = Infinity
  for (let turn = 0; turn < 6; turn++) {
    const angle = (Math.PI * turn) / 6
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    let lo = Infinity
    let hi = -Infinity
    for (const p of ring) {
      const across = p.x * c + p.y * s
      lo = Math.min(lo, across)
      hi = Math.max(hi, across)
    }
    least = Math.min(least, hi - lo)
  }
  return least
}

function contours(input: SheetPatternInput, scale: ScaleProfile): Draft {
  const { width, height } = input
  const size = Math.max(input.size, 1)
  const gap = Math.max(input.gap, 0.3)
  const variety = Math.min(1, Math.max(0, input.variety))
  let step = Math.max(0.3, Math.min(size / 10, gap / 2))
  if ((width / step) * (height / step) > 160000) step = Math.sqrt((width * height) / 160000)
  const nx = Math.max(16, Math.round(width / step))
  const ny = Math.max(8, Math.round(height / step))
  const even = input.even && !scale.flat
  const around = width / (2 * Math.PI)

  // one row of heights for every row of the grid; across, the grid closes on itself
  const value = new Float64Array(nx * (ny + 1))
  const sizeAt = new Float64Array(ny + 1)
  for (let iy = 0; iy <= ny; iy++) {
    const y = (height * iy) / ny
    const k = even ? scale.at(y) : 1
    sizeAt[iy] = k
    const radius = (around * k) / size
    const z = (even ? scale.down(y) : y) / size
    for (let ix = 0; ix < nx; ix++) {
      const turn = (2 * Math.PI * ix) / nx
      const px = radius * Math.cos(turn)
      const py = radius * Math.sin(turn)
      value[iy * nx + ix] = noise3(input.seed, px + 31.4, py + 15.9, z + 26.5) + variety * 0.5 * noise3(input.seed + 101, px * 2.3 + 5.3, py * 2.3 + 58.9, z * 2.3 + 79.3)
    }
  }
  /** The height at a grid point. Columns past either edge are the ones that come round from the other side. */
  const heightAt = (ix: number, iy: number): number => value[iy * nx + (((ix % nx) + nx) % nx)]

  // how steep the hills are on average decides how far apart in height the lines must be
  let slope = 0
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const v = heightAt(ix, iy)
      const k = sizeAt[iy]
      slope += Math.hypot((heightAt(ix + 1, iy) - v) / ((width / nx) * k), (heightAt(ix, iy + 1) - v) / ((height / ny) * k))
    }
  }
  const level = Math.max(1e-6, gap * (slope / (nx * ny)) * 1.25)
  const offset = 0.37 * level

  // marching squares: every grid square is crossed by the lines whose height lies between its corners
  interface Piece {
    a: number
    b: number
    pa: Pt
    pb: Pt
    used: boolean
  }
  const byLevel = new Map<number, Piece[]>()
  const cross = (h: number, ix0: number, iy0: number, ix1: number, iy1: number): Pt => {
    const v0 = heightAt(ix0, iy0)
    const v1 = heightAt(ix1, iy1)
    const t = (h - v0) / (v1 - v0)
    return { x: (width * (ix0 + (ix1 - ix0) * t)) / nx, y: (height * (iy0 + (iy1 - iy0) * t)) / ny }
  }
  // The lines are followed two squares past each edge and cut to the sheet afterwards, so a line
  // crosses the join the way it crosses any other place, and is as thick on one side of it as on the other.
  const past = 2
  const columns = nx + 2 * past + 1
  let pieces = 0
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = -past; ix < nx + past; ix++) {
      const tl = heightAt(ix, iy)
      const tr = heightAt(ix + 1, iy)
      const bl = heightAt(ix, iy + 1)
      const br = heightAt(ix + 1, iy + 1)
      const low = Math.min(tl, tr, bl, br)
      const high = Math.max(tl, tr, bl, br)
      const corner = iy * columns + ix + past
      for (let m = Math.ceil((low - offset) / level); m <= Math.floor((high - offset) / level); m++) {
        const h = offset + m * level
        // the sides of the square, each with a number of its own that its two squares agree on
        const top = { id: 2 * corner, on: tl > h !== tr > h, at: (): Pt => cross(h, ix, iy, ix + 1, iy) }
        const bottom = { id: 2 * (corner + columns), on: bl > h !== br > h, at: (): Pt => cross(h, ix, iy + 1, ix + 1, iy + 1) }
        const left = { id: 2 * corner + 1, on: tl > h !== bl > h, at: (): Pt => cross(h, ix, iy, ix, iy + 1) }
        const right = { id: 2 * (corner + 1) + 1, on: tr > h !== br > h, at: (): Pt => cross(h, ix + 1, iy, ix + 1, iy + 1) }
        const crossed = [top, right, bottom, left].filter((s) => s.on)
        const pairs: [typeof top, typeof top][] = []
        if (crossed.length === 2) pairs.push([crossed[0], crossed[1]])
        else if (crossed.length === 4) {
          // a saddle: which corners are joined is decided by the height in the middle
          const middle = (tl + tr + bl + br) / 4 > h
          if (tl > h === middle) pairs.push([top, right], [bottom, left])
          else pairs.push([top, left], [bottom, right])
        }
        for (const [p, q] of pairs) {
          const list = byLevel.get(m)
          const piece = { a: p.id, b: q.id, pa: p.at(), pb: q.at(), used: false }
          if (list) list.push(piece)
          else byLevel.set(m, [piece])
          if (++pieces > 400000) throw new Error('That would be too many contour lines. Put them further apart.')
        }
      }
    }
  }

  // the pieces of a line are joined where they share a side of a square
  const lines: DraftLine[] = []
  for (const list of byLevel.values()) {
    const at = new Map<number, Piece[]>()
    for (const piece of list) {
      for (const id of [piece.a, piece.b]) {
        const sharing = at.get(id)
        if (sharing) sharing.push(piece)
        else at.set(id, [piece])
      }
    }
    const walk = (from: number): Pt[] => {
      const out: Pt[] = []
      let here = from
      for (;;) {
        const next = (at.get(here) ?? []).find((p) => !p.used)
        if (!next) return out
        next.used = true
        out.push(next.a === here ? next.pb : next.pa)
        here = next.a === here ? next.b : next.a
      }
    }
    for (const piece of list) {
      if (piece.used) continue
      piece.used = true
      const forward = walk(piece.b)
      const backward = walk(piece.a)
      const points = [...backward.reverse(), piece.pa, piece.pb, ...forward]
      const first = points[0]
      const last = points[points.length - 1]
      const closed = points.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-9
      if (closed) points.pop()
      // a hilltop or a ridge that only just reaches a line's height would be a speck or a dash, not a ring
      if (closed && narrowest(points) < 0.3 * gap) continue
      if (points.length >= 2) lines.push({ points, closed, smooth: true })
    }
  }
  tooMany(lines.length)
  return { lines, discs: [], cells: null, corners: 'round', repeats: 0, count: lines.length }
}

export function draftOf(input: SheetPatternInput, scale: ScaleProfile): Draft {
  switch (input.kind) {
    case 'honeycomb':
      return honeycomb(input)
    case 'scales':
      return scales(input)
    case 'waves':
      return waves(input)
    case 'chevrons':
      return chevrons(input)
    case 'guilloche':
      return guilloche(input)
    case 'cells':
      return cells(input, scale)
    case 'dots':
      return dots(input, scale)
    case 'contours':
      return contours(input, scale)
  }
}
