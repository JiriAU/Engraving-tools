/**
 * The marker a photo is measured by: four points at the corners of a rectangle
 * of known size. Either marks the laser scored itself, which also say where
 * the machine is, or a sheet or card whose size is known.
 *
 * Millimetres here are counted from the first corner, across to the right and
 * down, as the marker lies on the bed seen from above.
 */

import type { Pt, Subpath } from '../bezier/cubic'
import { lineSeg } from '../bezier/cubic'
import { ellipsePath, rectPath } from '../svg/shapes'
import type { FlatGroup, PathStyle, Rect } from '../svg/types'

export type MarkerKind = 'marks' | 'sheet'

export interface Marker {
  kind: MarkerKind
  /** from corner 1 to corner 2 */
  width: number
  /** from corner 1 to corner 4 */
  height: number
}

export type SheetSize = 'a4' | 'a5' | 'letter' | 'card'

/** Things of a known size that are at hand. Paper lies with its long side across. */
export const SHEETS: Record<SheetSize, { label: string; width: number; height: number }> = {
  a4: { label: 'A4 paper', width: 297, height: 210 },
  a5: { label: 'A5 paper', width: 210, height: 148 },
  letter: { label: 'US Letter paper', width: 279.4, height: 215.9 },
  card: { label: 'Bank card', width: 85.6, height: 53.98 }
}

/** Each arm of a corner cross, from its middle. */
export const MARK_ARM = 6
/** The ring around the first mark, which tells the marks apart in a photo. */
export const MARK_RING = 3.5
/** Each arm of the smaller crosses half way along the sides. */
export const CHECK_ARM = 3
/** Room around the marks in a file. */
export const FILE_MARGIN = 5

/** The four corners, clockwise from the first as seen from above. */
export function markerCorners(m: Marker): Pt[] {
  return [
    { x: 0, y: 0 },
    { x: m.width, y: 0 },
    { x: m.width, y: m.height },
    { x: 0, y: m.height }
  ]
}

/** Half way along each side: marks that are not used to straighten the photo, and so show how well it was straightened. */
export function checkPoints(m: Marker): Pt[] {
  return [
    { x: m.width / 2, y: 0 },
    { x: m.width, y: m.height / 2 },
    { x: m.width / 2, y: m.height },
    { x: 0, y: m.height / 2 }
  ]
}

function line(a: Pt, b: Pt): Subpath {
  return { start: a, segs: [lineSeg(a, b)], closed: false }
}

function crossAt(p: Pt, arm: number): Subpath[] {
  return [line({ x: p.x - arm, y: p.y }, { x: p.x + arm, y: p.y }), line({ x: p.x, y: p.y - arm }, { x: p.x, y: p.y + arm })]
}

/**
 * What marks the marker in a drawing. For laser marks: a cross at each corner,
 * a ring around the first, and a smaller cross half way along each side. For a
 * sheet: its outline, with the first corner cut across. `moved` puts each
 * point somewhere else, for a picture in which the marks are not where they
 * truly are.
 */
export function markerGroup(m: Marker, style: PathStyle, moved: (p: Pt) => Pt = (p) => p): FlatGroup {
  const corners = markerCorners(m).map(moved)
  if (m.kind === 'sheet') {
    const flag = Math.min(m.width, m.height) * 0.12
    const a = moved({ x: flag, y: 0 })
    const b = moved({ x: 0, y: flag })
    return {
      type: 'group',
      id: 'marker',
      label: 'Marker',
      children: [
        { type: 'path', subpaths: [{ start: corners[0], segs: [lineSeg(corners[0], corners[1]), lineSeg(corners[1], corners[2]), lineSeg(corners[2], corners[3]), lineSeg(corners[3], corners[0])], closed: true }], style },
        { type: 'path', subpaths: [line(a, b)], style }
      ]
    }
  }
  // a point moved keeps its cross upright and its size: only its place changes
  const subpaths: Subpath[] = []
  for (const c of corners) subpaths.push(...crossAt(c, MARK_ARM))
  subpaths.push(...ellipsePath(corners[0].x, corners[0].y, MARK_RING, MARK_RING))
  for (const c of checkPoints(m).map(moved)) subpaths.push(...crossAt(c, CHECK_ARM))
  return { type: 'group', id: 'marker', label: 'Marker', children: [{ type: 'path', subpaths, style }] }
}

/** The rectangle around everything that marks the marker in a file. */
export function markerBounds(m: Marker): Rect {
  const arm = m.kind === 'marks' ? MARK_ARM : 0
  return { x: 0 - arm, y: 0 - arm, width: m.width + 2 * arm, height: m.height + 2 * arm }
}

/** A frame as a drawn rectangle, for previews. */
export function frame(r: Rect, style: PathStyle): FlatGroup {
  return { type: 'group', children: [{ type: 'path', subpaths: rectPath(r.x, r.y, r.width, r.height), style }] }
}
