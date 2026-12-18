/** Artwork laid on the straightened photo, and the file that carries it to the machine in its place. */

import type { Box, Pt } from '../bezier/cubic'
import { transformGroup } from '../svg/document'
import { type Matrix, applyMatrix, multiply, translate } from '../svg/transform'
import type { FlatGroup, FlatNode, PathStyle, Rect } from '../svg/types'
import { FILE_MARGIN, type Marker, markerBounds, markerGroup } from './marker'

export interface Placement {
  /** the middle of the artwork, in millimetres from the marker's first corner */
  x: number
  y: number
  /** how wide the artwork is drawn; its height follows */
  width: number
  /** turned clockwise as seen, in degrees */
  turn: number
}

/** From the artwork's own coordinates (its drawn part is `box`) to millimetres on the marker's surface. */
export function artworkMatrix(box: Box, p: Placement): Matrix {
  const k = p.width / (box.maxX - box.minX)
  const a = (p.turn * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2
  // centre to the origin, to size, turned, then to its place
  return multiply(translate(p.x, p.y), multiply([cos, sin, -sin, cos, 0, 0], [k, 0, 0, k, -cx * k, -cy * k]))
}

/** The corners of the artwork's box where it lies, clockwise from its own top left. */
export function placedCorners(box: Box, p: Placement): Pt[] {
  const m = artworkMatrix(box, p)
  return [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY }
  ].map((c) => applyMatrix(m, c))
}

/** The upright rectangle around the artwork where it lies. */
export function placedBounds(box: Box, p: Placement): Rect {
  const c = placedCorners(box, p)
  const minX = Math.min(...c.map((q) => q.x))
  const minY = Math.min(...c.map((q) => q.y))
  return { x: minX, y: minY, width: Math.max(...c.map((q) => q.x)) - minX, height: Math.max(...c.map((q) => q.y)) - minY }
}

/** The artwork's height where it lies, before it is turned. */
export function placedHeight(box: Box, p: Placement): number {
  return (p.width * (box.maxY - box.minY)) / (box.maxX - box.minX)
}

/** Whether a point lies on the artwork's box. */
export function onArtwork(box: Box, p: Placement, at: Pt): boolean {
  const a = (-p.turn * Math.PI) / 180
  const dx = at.x - p.x
  const dy = at.y - p.y
  const x = dx * Math.cos(a) - dy * Math.sin(a)
  const y = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(x) <= p.width / 2 && Math.abs(y) <= placedHeight(box, p) / 2
}

/** How far the artwork reaches past the marker's rectangle, in millimetres; 0 when it lies within. */
export function pastMarker(marker: Marker, box: Box, p: Placement): number {
  const b = placedBounds(box, p)
  return Math.max(0, -b.x, -b.y, b.x + b.width - marker.width, b.y + b.height - marker.height)
}

/** The same drawing in one colour, as it shows burned into the item. Pictures in it are only made fainter. */
export function tinted(group: FlatGroup, colour: string, opacity = 1): FlatGroup {
  const visit = (n: FlatNode): FlatNode => {
    if (n.type === 'group') return { ...n, children: n.children.map(visit) }
    if (n.type === 'image') return { ...n, opacity: n.opacity * opacity }
    return { ...n, style: { ...n.style, fill: n.style.fill ? colour : null, stroke: n.style.stroke ? colour : null, opacity: n.style.opacity * opacity } }
  }
  return visit(group) as FlatGroup
}

export interface PlacedFile {
  group: FlatGroup
  widthMm: number
  heightMm: number
  /** where the marker's first corner lies on the page */
  origin: Pt
  /** whether the page is the same as that of the marks file, so that the two lie on each other at the same position */
  sameAsMarks: boolean
}

/** The page of the file that holds only the marks. */
export function marksPage(marker: Marker): { widthMm: number; heightMm: number; origin: Pt } {
  const b = markerBounds(marker)
  return { widthMm: b.width + 2 * FILE_MARGIN, heightMm: b.height + 2 * FILE_MARGIN, origin: { x: FILE_MARGIN - b.x, y: FILE_MARGIN - b.y } }
}

/** The marks alone, to score before the item is laid down. */
export function marksFile(marker: Marker, style: PathStyle): PlacedFile {
  const page = marksPage(marker)
  return { group: transformGroup(markerGroup(marker, style), translate(page.origin.x, page.origin.y)), ...page, sameAsMarks: true }
}

/**
 * The artwork in its place with the marker drawn as a guide: the guide is laid
 * on the real marker at the machine, and the artwork then lies where it was
 * put on the photo. `artwork` is already in the marker's millimetres.
 */
export function placedFile(marker: Marker, artwork: FlatGroup, artworkBounds: Rect, guide: PathStyle): PlacedFile {
  const b = markerBounds(marker)
  const minX = Math.min(b.x, artworkBounds.x)
  const minY = Math.min(b.y, artworkBounds.y)
  const maxX = Math.max(b.x + b.width, artworkBounds.x + artworkBounds.width)
  const maxY = Math.max(b.y + b.height, artworkBounds.y + artworkBounds.height)
  const origin = { x: FILE_MARGIN - minX, y: FILE_MARGIN - minY }
  const group: FlatGroup = {
    type: 'group',
    children: [
      { ...transformGroup(markerGroup(marker, guide), translate(origin.x, origin.y)), id: 'guide', label: 'Guide, not lasered' },
      { ...transformGroup(artwork, translate(origin.x, origin.y)), id: 'artwork', label: 'Artwork' }
    ]
  }
  const sameAsMarks = minX >= b.x - 1e-9 && minY >= b.y - 1e-9 && maxX <= b.x + b.width + 1e-9 && maxY <= b.y + b.height + 1e-9
  return { group, widthMm: maxX - minX + 2 * FILE_MARGIN, heightMm: maxY - minY + 2 * FILE_MARGIN, origin, sameAsMarks }
}
