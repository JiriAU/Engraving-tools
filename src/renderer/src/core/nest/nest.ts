/**
 * Sheet nesting: cut parts of any shape packed onto as few sheets as possible.
 *
 * Every part, at every turn allowed, is drawn on a fine grid, grown by half the
 * gap (and a little more, so that no cell it touches is missed). The sheets are
 * grids too. Parts go on largest first; each takes the first place, row by row
 * from the top, where none of its cells meets a taken one, at the turn that
 * leaves it highest up, on the first sheet with room. Because whole shapes are
 * tested and not their boxes, an L takes the corner of another, and a small
 * part can go inside the hole cut out of a large one.
 *
 * Each row of a sheet keeps, for every cell, how many free cells follow it, so
 * a place is tested a run at a time, and a run that does not fit says how far
 * along the next place to try is.
 */

import type { Pt } from '../bezier/cubic'
import { CUT_COLOR, CUT_LAST_COLOR, CUT_SECOND_COLOR, normalizeColor } from '../svg/laser'
import { type Region, evenOddRegion, flattenSubpath, grow, piecesOf, regionArea, regionBounds, regionOfArtwork, ringContains, subtract, unite, withoutHoles } from '../shape/region'
import { transformGroup } from '../svg/document'
import type { Matrix } from '../svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type NestTurns = 'none' | 'half' | 'quarter' | 'eighth' | 'fine'

/** The turns each choice allows, in degrees. */
export const TURN_STEPS: Record<NestTurns, number[]> = {
  none: [0],
  half: [0, 180],
  quarter: [0, 90, 180, 270],
  eighth: [0, 45, 90, 135, 180, 225, 270, 315],
  fine: Array.from({ length: 24 }, (_, i) => i * 15)
}

/** A part to nest: its shape, and everything drawn on it, which moves with it. */
export interface NestPart {
  name: string
  /** the material it takes, y downward; holes in it are free for other parts */
  outline: Region
  art: FlatGroup
  count: number
}

export interface NestOptions {
  width: number
  height: number
  margin: number
  gap: number
  turns: NestTurns
  /** grid cell, mm; 0 picks one from the sheet size */
  cell: number
  /** let parts go inside the holes of others */
  inHoles: boolean
}

export const NEST_DEFAULTS: NestOptions = { width: 400, height: 300, margin: 5, gap: 2, turns: 'quarter', cell: 0, inHoles: true }

export interface NestSpot {
  part: number
  /** the turn, degrees clockwise on the sheet */
  turn: number
  /** where the part's own 0,0 lands */
  matrix: Matrix
}

export interface NestSheet {
  spots: NestSpot[]
  group: FlatGroup
  page: Rect
  /** names of the parts on it, with how many of each */
  parts: { name: string; count: number }[]
}

export interface Nested {
  sheets: NestSheet[]
  /** how much of the sheets the parts take, 0..1 */
  used: number
  /** the grid cell used, mm */
  cell: number
}

/** The grid cell for a sheet: fine enough to waste little, coarse enough to be quick. */
export function cellFor(o: Pick<NestOptions, 'width' | 'height' | 'cell'>): number {
  if (o.cell > 0) return o.cell
  return Math.min(2, Math.max(0.2, Math.sqrt((o.width * o.height) / 1500000)))
}

/** A shape on the grid: for each row, the runs of taken cells as [from, to). */
interface Raster {
  w: number
  h: number
  rows: number[][]
  /** the longest run in each row */
  widest: number[]
  /** cells taken */
  cells: number
  /** from the part's own coordinates to the raster's, in mm, before the place on the sheet is added */
  matrix: Matrix
}

function rotation(deg: number): Matrix {
  const a = (deg * Math.PI) / 180
  const c = Math.abs(Math.cos(a)) < 1e-12 ? 0 : Math.cos(a)
  const s = Math.abs(Math.sin(a)) < 1e-12 ? 0 : Math.sin(a)
  // clockwise on a page with y downward
  return [c, s, -s, c, 0, 0]
}

function apply(m: Matrix, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }
}

/** Cells whose centre is inside the region, a row at a time (the region is clean, so even-odd is right). */
function scan(region: Region, w: number, h: number, cell: number): number[][] {
  const rows: number[][] = []
  for (let j = 0; j < h; j++) {
    const y = (j + 0.5) * cell
    const xs: number[] = []
    for (const ring of region) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        if (a.y <= y === b.y <= y) continue
        xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
      }
    }
    xs.sort((p, q) => p - q)
    const runs: number[] = []
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] / cell - 0.5))
      const to = Math.min(w, Math.floor(xs[k + 1] / cell - 0.5) + 1)
      if (to <= from) continue
      // runs from touching crossings join up
      if (runs.length > 0 && runs[runs.length - 1] >= from) runs[runs.length - 1] = Math.max(runs[runs.length - 1], to)
      else runs.push(from, to)
    }
    rows.push(runs)
  }
  return rows
}

function rasterOf(outline: Region, turn: number, grown: number, cell: number): Raster {
  const r = rotation(turn)
  const turned = outline.map((ring) => ring.map((p) => apply(r, p)))
  const box = regionBounds(turned)
  if (!box) throw new Error('A part has no shape.')
  const big = grow(turned, grown)
  const m: Matrix = [r[0], r[1], r[2], r[3], grown - box.x, grown - box.y]
  const moved = big.map((ring) => ring.map((p) => ({ x: p.x - box.x + grown, y: p.y - box.y + grown })))
  const w = Math.ceil((box.width + 2 * grown) / cell)
  const h = Math.ceil((box.height + 2 * grown) / cell)
  const rows = scan(moved, w, h, cell)
  let cells = 0
  const widest = rows.map((runs) => {
    let most = 0
    for (let k = 0; k < runs.length; k += 2) {
      most = Math.max(most, runs[k + 1] - runs[k])
      cells += runs[k + 1] - runs[k]
    }
    return most
  })
  return { w, h, rows, widest, cells, matrix: m }
}

/** A sheet's grid: whether each cell is taken, and the free run from each cell. */
class Grid {
  readonly free: Int32Array
  readonly rowMost: Int32Array
  constructor(
    readonly w: number,
    readonly h: number
  ) {
    this.free = new Int32Array(w * h)
    this.rowMost = new Int32Array(h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) this.free[y * w + x] = w - x
      this.rowMost[y] = w
    }
  }

  /** The first place, row by row from `start`, where the raster fits; -1 when there is none. */
  find(r: Raster, start: number): number {
    const { w, h, free, rowMost } = this
    if (r.w > w || r.h > h) return -1
    for (let y = Math.floor(start / w); y + r.h <= h; y++) {
      let rowsFit = true
      for (let j = 0; j < r.h; j++) {
        if (rowMost[y + j] < r.widest[j]) {
          rowsFit = false
          break
        }
      }
      if (!rowsFit) continue
      let x = y === Math.floor(start / w) ? start % w : 0
      while (x + r.w <= w) {
        let next = -1
        for (let j = 0; j < r.h && next < 0; j++) {
          const runs = r.rows[j]
          const base = (y + j) * w + x
          for (let k = 0; k < runs.length; k += 2) {
            const have = free[base + runs[k]]
            if (have < runs[k + 1] - runs[k]) {
              // nothing before the taken cell this run met can fit this run
              next = x + have + 1
              break
            }
          }
        }
        if (next < 0) return y * w + x
        x = next
      }
    }
    return -1
  }

  take(r: Raster, at: number): void {
    const { w, free, rowMost } = this
    const y0 = Math.floor(at / w)
    const x0 = at % w
    for (let j = 0; j < r.h; j++) {
      const y = y0 + j
      const runs = r.rows[j]
      if (runs.length === 0) continue
      for (let k = 0; k < runs.length; k += 2) for (let x = x0 + runs[k]; x < x0 + runs[k + 1]; x++) free[y * w + x] = 0
      // the free runs of this row, again from the right
      let most = 0
      let run = 0
      for (let x = w - 1; x >= 0; x--) {
        run = free[y * w + x] === 0 ? 0 : run + 1
        free[y * w + x] = run
        most = Math.max(most, run)
      }
      rowMost[y] = most
    }
  }
}

/** Where every copy of every part goes, sheet by sheet. Throws, naming the part, when one fits on no sheet. */
export function nest(parts: NestPart[], raw: NestOptions): Nested {
  const o = { ...NEST_DEFAULTS, ...raw }
  if (!(o.width > 0 && o.height > 0)) throw new Error('Give the sheet a size.')
  const cell = cellFor(o)
  const grown = Math.max(0, o.gap) / 2 + cell * 0.75
  const gw = Math.floor((o.width - 2 * o.margin + 2 * grown) / cell)
  const gh = Math.floor((o.height - 2 * o.margin + 2 * grown) / cell)
  if (!(gw > 0 && gh > 0)) throw new Error('The sheet is too small for its margins.')
  const origin = o.margin - grown
  const turns = TURN_STEPS[o.turns] ?? [0]

  const shapes = parts.map((p) => (o.inHoles ? p.outline : withoutHoles(p.outline)))
  const rasters = shapes.map((outline, i) => {
    if (regionArea(outline) <= 0) throw new Error(`“${parts[i].name}” has no shape to nest.`)
    // a turn that gives the same raster as another is left out
    const seen = new Set<string>()
    return turns
      .map((t) => ({ turn: t, raster: rasterOf(outline, t, grown, cell) }))
      .filter((r) => {
        const key = `${r.raster.w}x${r.raster.h}:${r.raster.rows.map((x) => x.join(',')).join(';')}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
  })
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].count > 0 && !rasters[i].some((r) => r.raster.w <= gw && r.raster.h <= gh)) {
      const b = regionBounds(parts[i].outline) as Rect
      throw new Error(`“${parts[i].name}”, ${+b.width.toFixed(1)} × ${+b.height.toFixed(1)} mm, does not fit on a sheet of ${+o.width.toFixed(1)} × ${+o.height.toFixed(1)} mm with its margins${turns.length === 1 ? ' without turning it' : ''}.`)
    }
  }

  // largest first, so the small parts fill in round them
  const order: number[] = []
  parts.forEach((p, i) => {
    for (let k = 0; k < Math.max(0, Math.floor(p.count)); k++) order.push(i)
  })
  const size = (i: number): number => Math.max(...rasters[i].map((r) => r.raster.cells))
  order.sort((a, b) => size(b) - size(a) || a - b)

  const grids: Grid[] = []
  const spots: NestSpot[][] = []
  // a place that did not fit a raster never will, as sheets only fill up: each search goes on from the last
  const resume = new Map<string, number>()
  for (const i of order) {
    let done = false
    for (let s = 0; s <= grids.length && !done; s++) {
      if (s === grids.length) {
        grids.push(new Grid(gw, gh))
        spots.push([])
      }
      const grid = grids[s]
      let best: { at: number; k: number; score: number } | null = null
      rasters[i].forEach((r, k) => {
        const key = `${i}:${k}:${s}`
        const at = grid.find(r.raster, resume.get(key) ?? 0)
        resume.set(key, at < 0 ? gw * gh : at)
        if (at < 0) return
        // highest bottom edge first, then furthest left
        const score = (Math.floor(at / gw) + r.raster.h) * (gw + 1) + (at % gw)
        if (!best || score < best.score) best = { at, k, score }
      })
      if (!best) continue
      const { at, k } = best as { at: number; k: number }
      const r = rasters[i][k]
      grid.take(r.raster, at)
      const dx = origin + (at % gw) * cell
      const dy = origin + Math.floor(at / gw) * cell
      const m = r.raster.matrix
      spots[s].push({ part: i, turn: r.turn, matrix: [m[0], m[1], m[2], m[3], m[4] + dx, m[5] + dy] })
      done = true
    }
  }

  const sheets = spots.map((list): NestSheet => {
    const children: FlatNode[] = list.map((spot) => ({ ...transformGroup(parts[spot.part].art, spot.matrix), id: undefined }))
    const counts: { name: string; count: number }[] = []
    for (const spot of list) {
      const known = counts.find((c) => c.name === parts[spot.part].name)
      if (known) known.count++
      else counts.push({ name: parts[spot.part].name, count: 1 })
    }
    return { spots: list, group: { type: 'group', children }, page: { x: 0, y: 0, width: o.width, height: o.height }, parts: counts }
  })
  const area = order.reduce((a, i) => a + regionArea(parts[i].outline), 0)
  return { sheets, used: sheets.length ? area / (sheets.length * o.width * o.height) : 0, cell }
}

const CUT_COLOURS = new Set([CUT_COLOR, CUT_SECOND_COLOR, CUT_LAST_COLOR])

/**
 * The parts in a drawing, in mm with y downward. Closed lines in a cut colour mark the
 * edges of the material, with what they enclose taken even-odd, so a cut-out hole is a
 * hole; the rest of the drawing (engraving, scoring, fills) is laid on top. Without cut
 * lines the whole drawing is the material. With `separate`, every piece that does not
 * touch another is a part of its own, and takes what is drawn on it.
 */
export function partsOfArtwork(name: string, art: FlatGroup, separate: boolean): { name: string; outline: Region; art: FlatGroup }[] {
  const cutRings: Pt[][] = []
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') n.children.forEach(visit)
    else if (n.type === 'path' && n.style.stroke && CUT_COLOURS.has(normalizeColor(n.style.stroke))) {
      for (const sp of n.subpaths) if (sp.closed) cutRings.push(flattenSubpath(sp, 0.05))
    }
  }
  visit(art)
  // the cut lines themselves are the edge of the material, not something on it
  const notCut = (n: FlatNode): FlatNode | null => {
    if (n.type === 'group') return { ...n, children: n.children.map(notCut).filter((c): c is FlatNode => c !== null) }
    if (n.type === 'path' && n.style.stroke && CUT_COLOURS.has(normalizeColor(n.style.stroke))) return n.style.fill ? { ...n, style: { ...n.style, stroke: null } } : null
    return n
  }
  const drawn = regionOfArtwork(notCut(art) as FlatGroup)
  let outline: Region
  if (cutRings.length > 0) {
    const cut = evenOddRegion(cutRings)
    // what is drawn outside every cut line still needs material
    outline = unite(cut, subtract(drawn, withoutHoles(cut)))
  } else outline = withoutHoles(drawn)
  if (regionArea(outline) <= 0) return []
  if (!separate) {
    const n = normalized(art, outline)
    return [{ name, outline: n.outline, art: n.art }]
  }
  const pieces = piecesOf(outline)
  if (pieces.length <= 1) {
    const n = normalized(art, outline)
    return [{ name, outline: n.outline, art: n.art }]
  }
  // each piece takes the lines that start on it, and the pictures whose middle is on it
  const near = pieces.map((p) => grow(p, 0.5))
  const owner = (pt: Pt): number => near.findIndex((region) => inside(region, pt))
  const split = pieces.map((): FlatNode[] => [])
  const walk = (n: FlatNode): void => {
    if (n.type === 'group') {
      n.children.forEach(walk)
      return
    }
    if (n.type === 'image') {
      const c = apply(n.matrix, { x: 0.5, y: 0.5 })
      const k = owner(c)
      if (k >= 0) split[k].push(n)
      return
    }
    const by = new Map<number, typeof n.subpaths>()
    for (const sp of n.subpaths) {
      const k = owner(sp.start)
      if (k < 0) continue
      by.set(k, [...(by.get(k) ?? []), sp])
    }
    for (const [k, subpaths] of by) split[k].push({ ...n, subpaths })
  }
  walk(art)
  return pieces.map((piece, k) => {
    const n = normalized({ type: 'group', children: split[k] }, piece)
    return { name: `${name} ${k + 1}`, outline: n.outline, art: n.art }
  })
}

function inside(region: Region, p: Pt): boolean {
  let n = 0
  for (const ring of region) if (ringContains(ring, p)) n++
  return n % 2 === 1
}

/** The part moved so its box starts at 0,0. */
function normalized(art: FlatGroup, outline: Region): { art: FlatGroup; outline: Region } {
  const b = regionBounds(outline) as Rect
  return {
    art: transformGroup(art, [1, 0, 0, 1, -b.x, -b.y]),
    outline: outline.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: p.y - b.y })))
  }
}
