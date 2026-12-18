/**
 * From a pattern's centre lines, dots and cells to the finished sheet: shapes
 * to engrave, or plain lines to score, cut to the sheet.
 *
 * Shapes to engrave are joined into one clean area, so nothing is engraved
 * twice where lines cross. A line may change thickness along its way, for a
 * fade or to stay even down a tumbler: it is then drawn in short lengths, each
 * a touch thicker than the last, too little to see or to feel.
 */

import type { Pt, Subpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, circle, grow, overlap, piecesOf, regionArea, strokeAll, subtract, unite } from '../shape/region'
import { engraveStyle, scoreStyle } from '../svg/laser'
import { ellipsePath } from '../svg/shapes'
import type { FlatGroup, Rect } from '../svg/types'
import { draftOf } from './kinds'
import { cellEdges, centroid, clipLine, growConvex, insetConvex, lineToSubpath, polygonArea, roundConvex } from './polygons'
import { scaleProfile } from './scale'
import { type Draft, type DraftLine, FINEST, type SheetPattern, type SheetPatternInput } from './types'

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function tidy(input: SheetPatternInput): SheetPatternInput {
  const number = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback)
  return {
    ...input,
    size: clamp(number(input.size, 10), 0.5, 10000),
    line: clamp(number(input.line, 0.5), 0.02, 100),
    gap: clamp(number(input.gap, 5), 0.5, 10000),
    rise: clamp(number(input.rise, 4), 0, 10000),
    strands: clamp(Math.round(number(input.strands, 6)), 1, 24),
    round: clamp(number(input.round, 0), 0, 1),
    variety: clamp(number(input.variety, 0), 0, 1),
    seed: Math.round(number(input.seed, 1)),
    fade: clamp(number(input.fade, 0), 0, 1)
  }
}

/** The pattern moved to the right, with what leaves the sheet coming back in on the left. */
function shifted(draft: Draft, by: number, width: number): Draft {
  const dx = ((by % width) + width) % width
  if (dx === 0) return draft
  const moves = [dx, dx - width]
  const move = (points: Pt[], d: number): Pt[] => points.map((p) => ({ x: p.x + d, y: p.y }))
  return {
    ...draft,
    lines: moves.flatMap((d) => draft.lines.map((l) => ({ ...l, points: move(l.points, d) }))),
    discs: draft.discs.map((d) => ({ ...d, x: (d.x + dx) % width })),
    cells: draft.cells ? moves.flatMap((d) => (draft.cells as Pt[][]).map((c) => move(c, d))) : null
  }
}

/** An open line that ends on the edge of the sheet, carried straight on a little, so its thickness is cut square there. */
function runOff(line: DraftLine, sheet: Rect, by: number): DraftLine {
  if (line.closed || line.points.length < 2) return line
  const onEdge = (p: Pt): boolean =>
    Math.abs(p.x - sheet.x) < 1e-6 || Math.abs(p.x - sheet.x - sheet.width) < 1e-6 || Math.abs(p.y - sheet.y) < 1e-6 || Math.abs(p.y - sheet.y - sheet.height) < 1e-6
  const beyond = (end: Pt, before: Pt): Pt | null => {
    const length = Math.hypot(end.x - before.x, end.y - before.y)
    return onEdge(end) && length > 1e-9 ? { x: end.x + ((end.x - before.x) / length) * by, y: end.y + ((end.y - before.y) / length) * by } : null
  }
  const pts = line.points
  const head = beyond(pts[0], pts[1])
  const tail = beyond(pts[pts.length - 1], pts[pts.length - 2])
  if (!head && !tail) return line
  return { ...line, points: [...(head ? [head] : []), ...pts, ...(tail ? [tail] : [])] }
}

/** A crumb left at the edge of the sheet is not worth engraving when it is thinner than this. */
const SLIVER = 0.12

/**
 * The area without the crumbs that cutting to the sheet leaves at its edges: the
 * last sliver of a dot or of a line that only just reaches over an edge. A laser
 * cannot draw them, and at the join the rest of the shape is on the other side anyway.
 */
function withoutSlivers(ink: Region, sheet: Rect): Region {
  return ink.filter((ring) => {
    if (polygonArea(ring) <= 0) return true
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of ring) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    const atEdge = minX < sheet.x + 1e-6 || minY < sheet.y + 1e-6 || maxX > sheet.x + sheet.width - 1e-6 || maxY > sheet.y + sheet.height - 1e-6
    if (!atEdge || Math.min(maxX - minX, maxY - minY) >= 1) return true
    return grow([ring], -SLIVER / 2).length > 0
  })
}

/**
 * What a cut along the top or the bottom of the sheet leaves thinner than this is
 * taken away. A fine laser line is about 0.1 mm, and a wrap is engraved a little
 * smaller than drawn at the narrow end of a tumbler, hence the bit more.
 */
const TRIM = 0.16

/**
 * The area without the thin ends that the top and the bottom edge of the sheet
 * cut: the long point of a line that leaves the sheet at a flat angle, the
 * sliver of one that only just reaches over the edge. A laser cannot draw them,
 * so the pattern ends there with a blunt end as wide as a fine line instead.
 * Nothing else is touched, and at the join the sheet is taken as going on.
 */
export function trimAtEdges(ink: Region, sheet: Rect, widthAt: (y: number) => number): Region {
  let out = ink
  const move = (region: Region, dx: number): Region => region.map((ring) => ring.map((p) => ({ x: p.x + dx, y: p.y })))
  for (const edge of [sheet.y, sheet.y + sheet.height]) {
    const w = widthAt(edge)
    if (!(w >= FINEST)) continue
    const depth = 6 * w
    const y0 = edge === sheet.y ? edge : edge - depth
    const strip: Region = [
      [
        { x: sheet.x, y: y0 },
        { x: sheet.x + sheet.width, y: y0 },
        { x: sheet.x + sheet.width, y: y0 + depth },
        { x: sheet.x, y: y0 + depth }
      ]
    ]
    const near = overlap(out, strip)
    if (near.length === 0) continue
    const around = unite(near, move(near, sheet.width), move(near, -sheet.width))
    const fine = 0.002
    const lost = subtract(around, grow(grow(around, -w / 2, fine), w / 2, fine))
    const cut: Region = []
    for (const piece of piecesOf(lost)) {
      let top = Infinity
      let bottom = -Infinity
      for (const p of piece[0]) {
        top = Math.min(top, p.y)
        bottom = Math.max(bottom, p.y)
      }
      // made by the cut: it lies along the edge, and does not go on into the sheet as a thin line of its own would
      const atEdge = edge === sheet.y ? top < edge + 0.002 && bottom < edge + 3 * w : bottom > edge - 0.002 && top > edge - 3 * w
      // every corner at the edge loses a crumb of its point this way, and is left as it is
      if (atEdge && regionArea(piece) > 0.2 * w * w) cut.push(...piece)
    }
    // a hair more, so that no shaving of it is left behind
    if (cut.length > 0) out = subtract(out, grow(cut, 0.003, fine))
  }
  return out
}

/** A ring that runs the way the outer rings of a region do. */
function outward(ring: Ring): Ring {
  return polygonArea(ring) >= 0 ? ring : [...ring].reverse()
}

/**
 * The area lines cover when each is as thick as its height on the sheet asks.
 * Lines of one thickness are done in one pass; where the thickness changes
 * they are cut into lengths that each keep one thickness.
 */
function strokeLines(lines: DraftLine[], thickAt: (y: number) => number, corners: 'round' | 'pointed', height: number, drawn: (w: number) => void): Region {
  if (lines.length === 0) return []
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i <= 32; i++) {
    const w = thickAt((height * i) / 32)
    lo = Math.min(lo, w)
    hi = Math.max(hi, w)
  }
  if (hi < FINEST) return []
  const region: Region = []
  if (hi - lo < 0.004) {
    const w = (lo + hi) / 2
    drawn(w)
    region.push(...strokeAll(lines.filter((l) => !l.closed).map((l) => l.points), false, w, corners))
    region.push(...strokeAll(lines.filter((l) => l.closed).map((l) => l.points), true, w, corners))
    return region
  }

  const step = Math.max(0.02, (hi - lo) / 40)
  const open = new Map<number, Pt[][]>()
  const closed = new Map<number, Pt[][]>()
  const add = (to: Map<number, Pt[][]>, q: number, points: Pt[]): void => {
    const list = to.get(q)
    if (list) list.push(points)
    else to.set(q, [points])
  }
  const least = Math.ceil(FINEST / step)
  for (const line of lines) {
    // a line of a row is drawn whole or not at all
    if (line.row !== undefined && thickAt(line.row) < FINEST) continue
    const pts = line.closed ? [...line.points, line.points[0]] : line.points
    // long straight pieces are cut up first, so that none changes thickness by more than half a step
    const fine: Pt[] = [pts[0]]
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const parts = clamp(Math.ceil(Math.abs(thickAt(a.y) - thickAt(b.y)) / (step / 2)), 1, 200)
      for (let s = 1; s <= parts; s++) fine.push(s === parts ? b : { x: a.x + ((b.x - a.x) * s) / parts, y: a.y + ((b.y - a.y) * s) / parts })
    }
    const runs: { q: number; points: Pt[] }[] = []
    let run: Pt[] = [fine[0]]
    let q = 0
    for (let i = 1; i < fine.length; i++) {
      const at = Math.round(thickAt((fine[i - 1].y + fine[i].y) / 2) / step)
      const here = line.row !== undefined ? Math.max(least, at) : at
      if (run.length > 1 && here !== q) {
        runs.push({ q, points: run })
        run = [fine[i - 1]]
      }
      q = here
      run.push(fine[i])
    }
    runs.push({ q, points: run })
    if (line.closed && runs.length === 1) add(closed, runs[0].q, fine.slice(0, -1))
    else for (const r of runs) add(open, r.q, r.points)
  }
  for (const [groups, isClosed] of [
    [open, false],
    [closed, true]
  ] as const) {
    for (const [q, list] of groups) {
      const w = q * step
      if (w < FINEST) continue
      drawn(w)
      region.push(...strokeAll(list, isClosed, w, corners))
    }
  }
  return region
}

/** A generated pattern, ready to preview, to save or to put on a tumbler. */
export function makeSheetPattern(raw: SheetPatternInput): SheetPattern {
  const input = tidy(raw)
  const { width, height } = input
  if (!(width > 0) || !(height > 0)) throw new Error('The sheet needs a width and a height.')
  const scale = scaleProfile(height, input.scaleAt)
  const sheet: Rect = { x: 0, y: 0, width, height }
  const sheetRing: Ring = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height }
  ]
  let draft = draftOf(input, scale)
  if (input.shift) draft = shifted(draft, input.shift, width)

  const fadeAt = (y: number): number => 1 - input.fade * (input.fadeToward === 'bottom' ? y / height : 1 - y / height)
  // lines to score have no thickness to fade or to keep even: only dots, whose size is their shape, still follow it
  const thickAt = (at: number): number => {
    const y = clamp(at, 0, height)
    return (input.line * fadeAt(y)) / (input.even ? scale.at(y) : 1)
  }
  let thinnest = Infinity
  let thickest = 0
  const drawn = (w: number): void => {
    thinnest = Math.min(thinnest, w)
    thickest = Math.max(thickest, w)
  }

  /** The dots that are drawn, with the copies of those that reach over the join. */
  const discs: { x: number; y: number; r: number }[] = []
  let dotsDrawn = 0
  for (const d of draft.discs) {
    const r = (thickAt(d.y) * d.size) / 2
    if (2 * r < FINEST || d.y - r < 0 || d.y + r > height) continue
    drawn(2 * r)
    dotsDrawn++
    // a dot that would reach over the join by a sliver is moved to touch it instead
    let x = d.x
    const sliver = Math.min(SLIVER, r / 2)
    if (x - r < 0 && r - x < sliver) x = r
    else if (x + r > width && r - (width - x) < sliver) x = width - r
    discs.push({ x, y: d.y, r })
    if (x - r < 0) discs.push({ x: x + width, y: d.y, r })
    if (x + r > width) discs.push({ x: x - width, y: d.y, r })
  }

  // Cells, each with the thickness of its walls. Whole cells only: those that the top or the bottom
  // edge would cut are left out, walls and all, which gives the pattern an edge of its own.
  const walled: { cell: Pt[]; w: number }[] = []
  let cellsDrawn = 0
  for (const cell of draft.cells ?? []) {
    const middle = centroid(cell)
    const w = thickAt(middle.y)
    const margin = input.output === 'fill' && w >= FINEST ? w / 2 : 0
    if (input.whole && cell.some((p) => p.y < margin - 1e-9 || p.y > height - margin + 1e-9)) continue
    walled.push({ cell, w })
    if (middle.x >= 0 && middle.x < width && middle.y > 0 && middle.y < height) cellsDrawn++
  }

  let group: FlatGroup
  let coverage = 0
  if (input.output === 'lines') {
    const subpaths: Subpath[] = []
    const lines = [...draft.lines, ...cellEdges(walled.map((c) => c.cell))]
    for (const line of lines) for (const part of clipLine(line, sheet)) subpaths.push(lineToSubpath(part))
    for (const d of discs) {
      if (d.x - d.r >= 0 && d.x + d.r <= width) subpaths.push(...ellipsePath(d.x, d.y, d.r, d.r))
      else for (const part of clipLine({ points: circle(d.x, d.y, d.r), closed: true, smooth: true }, sheet)) subpaths.push(lineToSubpath(part))
    }
    if (draft.discs.length === 0) {
      thinnest = 0
      thickest = 0
    }
    group = { type: 'group', children: subpaths.length > 0 ? [{ type: 'path', subpaths, style: scoreStyle() }] : [] }
  } else {
    let ink: Region
    if (draft.cells) {
      const rings: Region = []
      const outsides: Region = []
      for (const { cell, w } of walled) {
        // where the walls have faded away the cells touch, and nothing is left between them
        if (w < FINEST) {
          rings.push(outward(cell))
          outsides.push(outward(cell))
          continue
        }
        drawn(w)
        outsides.push(outward(growConvex(cell, w / 2)))
        const inner = insetConvex(cell, w / 2)
        if (inner) rings.push(roundConvex(inner, input.round))
      }
      if (input.invert) ink = overlap(rings, [sheetRing])
      // the walls of whole cells are what lies between the outside of each cell's wall and its inside
      else ink = input.whole ? overlap(subtract(outsides, rings), [sheetRing]) : subtract([sheetRing], rings)
    } else {
      const reach = input.line * 3
      const parts = strokeLines(
        draft.lines.map((l) => runOff(l, sheet, reach)),
        thickAt,
        draft.corners,
        height,
        drawn
      )
      for (const d of discs) parts.push(outward(circle(d.x, d.y, d.r)))
      ink = input.invert ? subtract([sheetRing], parts) : withoutSlivers(overlap(parts, [sheetRing]), sheet)
    }
    // what the top or the bottom edge cuts to a point too fine to engrave goes; lines drawn finer still are meant to be
    ink = trimAtEdges(ink, sheet, (y) => Math.min(TRIM, 0.8 * thickAt(y)))
    coverage = regionArea(ink) / (width * height)
    const subpaths = regionToCurves(ink)
    group = { type: 'group', children: subpaths.length > 0 ? [{ type: 'path', subpaths, style: engraveStyle() }] : [] }
  }

  return {
    group,
    bounds: sheet,
    repeats: draft.repeats,
    repeatWidth: draft.repeats > 0 ? width / draft.repeats : 0,
    count: draft.discs.length > 0 ? dotsDrawn : draft.cells ? cellsDrawn : draft.count,
    coverage,
    thinnest: Number.isFinite(thinnest) ? thinnest : 0,
    thickest
  }
}
