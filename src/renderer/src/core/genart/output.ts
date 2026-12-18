/**
 * Generated art as a file. Every kind makes either shapes (a region) or
 * centre lines, and the output turns them into what the laser does:
 *
 * - fill: the shapes engraved, in black
 * - outline: only the edges of the shapes engraved, as lines of a thickness
 * - lines: the edges, or the centre lines, as thin blue lines to score
 * - cut: the edges as red lines to cut out
 *
 * Millimetres, y downward.
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'
import { fitLine, fitRing, regionToCurves } from '../shape/fitCurves'
import { type Region, grow, piecesOf, regionBounds, strokeAll, subtract, unite } from '../shape/region'
import { cutStyle, engraveStyle, guideStyle, scoreStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, PathStyle, Rect } from '../svg/types'

export type ArtOutput = 'fill' | 'outline' | 'lines' | 'cut'

/** A centre line, open or closed. */
export interface ArtLine {
  points: Pt[]
  closed: boolean
}

/** What a kind of art makes before it is given an output. */
export interface ArtDraft {
  /** filled shapes */
  region?: Region
  /** lines drawn at a thickness to engrave, or scored as they are */
  lines?: ArtLine[]
  /** lines that show something and are not lasered, such as the way through a maze */
  guides?: ArtLine[]
  /** the area of the piece, for the page */
  bounds: Rect
}

export interface ArtFile {
  group: FlatGroup
  /** the area of the file, with room around the art */
  page: Rect
  /** separate pieces, for a cut-out: more than one falls apart */
  pieces: number
  /** shapes drawn, for the summary */
  paths: number
}

/** Room left around the art on the saved page. */
export const PAGE_MARGIN = 2

const pathNode = (id: string, subpaths: Subpath[], style: PathStyle): FlatNode => ({ type: 'path', id, subpaths, style })

/** A line through the points with real corners, as a guide is drawn. */
function polyline(l: ArtLine): Subpath {
  return { start: { ...l.points[0] }, segs: l.points.slice(1).map((p, i) => lineSeg(l.points[i], p)), closed: l.closed }
}

function asCurves(lines: ArtLine[]): Subpath[] {
  return lines.filter((l) => l.points.length >= 2).map((l) => (l.closed ? fitRing(l.points) : fitLine(l.points)))
}

/**
 * The shapes the art makes at the given output: centre lines become shapes
 * of the line thickness, except when they are scored, which takes them as
 * they are.
 */
export function artRegion(draft: ArtDraft, line: number): Region {
  const parts: Region = [...(draft.region ?? [])]
  const lines = draft.lines ?? []
  if (lines.length > 0 && line > 0) {
    parts.push(...strokeAll(lines.filter((l) => l.closed).map((l) => l.points), true, line, 'round'))
    parts.push(...strokeAll(lines.filter((l) => !l.closed).map((l) => l.points), false, line, 'round', true))
  }
  return parts
}

/**
 * The art as a file. `line` is the thickness of engraved lines and edges. A
 * region and lines together are joined into one shape first.
 */
export function artFile(draft: ArtDraft, output: ArtOutput, line: number): ArtFile {
  const children: FlatNode[] = []
  let pieces = 0
  let paths = 0
  const hasLines = (draft.lines?.length ?? 0) > 0
  if (output === 'lines' && hasLines && !draft.region) {
    // centre lines are scored as they are
    const subpaths = asCurves(draft.lines!)
    children.push(pathNode('score', subpaths, scoreStyle()))
    paths = subpaths.length
  } else {
    const whole = unite(artRegion(draft, line))
    pieces = piecesOf(whole).length
    if (output === 'fill') {
      const subpaths = regionToCurves(whole)
      children.push(pathNode('engrave', subpaths, engraveStyle()))
      paths = subpaths.length
    } else if (output === 'outline') {
      const edges = subtract(whole, grow(whole, -line))
      const subpaths = regionToCurves(edges)
      children.push(pathNode('engrave', subpaths, engraveStyle()))
      paths = subpaths.length
    } else {
      const subpaths = regionToCurves(whole)
      children.push(pathNode(output === 'cut' ? 'cut' : 'score', subpaths, output === 'cut' ? cutStyle() : scoreStyle()))
      paths = subpaths.length
    }
  }
  if (draft.guides && draft.guides.length > 0) children.push(pathNode('guide', draft.guides.filter((l) => l.points.length >= 2).map(polyline), guideStyle()))
  const b = draft.bounds
  const page = { x: b.x - PAGE_MARGIN, y: b.y - PAGE_MARGIN, width: b.width + 2 * PAGE_MARGIN, height: b.height + 2 * PAGE_MARGIN }
  return { group: { type: 'group', children }, page, pieces, paths }
}

/** The box around a region, or the given fallback when it is empty. */
export function boundsOf(region: Region, fallback: Rect): Rect {
  return regionBounds(region) ?? fallback
}
