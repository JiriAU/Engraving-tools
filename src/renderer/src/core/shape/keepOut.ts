/**
 * Whether artwork runs into a keep-out zone of the tumbler. Both are in the same flat
 * space (the laser file). Only what lies near a zone is looked at closely, so artwork
 * of many parts costs little.
 */

import type { Pt } from '../bezier/cubic'
import type { FlatGroup, FlatImage, FlatNode, FlatPath } from '../svg/types'
import { applyMatrix } from '../svg/transform'
import { type Region, overlap, regionArea, regionOfArtwork, unite } from './region'

interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function boxOf(points: Iterable<Pt>, pad = 0): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const p of points) {
    if (p.x < box.minX) box.minX = p.x
    if (p.x > box.maxX) box.maxX = p.x
    if (p.y < box.minY) box.minY = p.y
    if (p.y > box.maxY) box.maxY = p.y
  }
  return { minX: box.minX - pad, minY: box.minY - pad, maxX: box.maxX + pad, maxY: box.maxY + pad }
}

const apart = (a: Box, b: Box): boolean => a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY

const UNIT: Pt[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 }
]

/** The frame of a picture carried through a warp, as a ring of points: each side is walked in steps, since a warp bends it. */
export function frameThrough(image: FlatImage, to: (x: number, y: number) => Pt, steps = 16): Pt[] {
  const points: Pt[] = []
  UNIT.forEach((from, side) => {
    const next = UNIT[(side + 1) % 4]
    for (let i = 0; i < steps; i++) {
      const t = i / steps
      const d = applyMatrix(image.matrix, { x: from.x + (next.x - from.x) * t, y: from.y + (next.y - from.y) * t })
      points.push(to(d.x, d.y))
    }
  })
  return points
}

/** Where a picture lies, for one that is not placed by its own matrix: its outline, or null when it is nowhere. */
export type ImageOutline = (image: FlatImage) => Pt[] | null

/** The points that hold a path: its curves' control points. */
function pathPoints(node: FlatPath): Pt[] {
  const points: Pt[] = []
  for (const sp of node.subpaths) {
    points.push(sp.start)
    for (const seg of sp.segs) points.push(seg.c1, seg.c2, seg.p)
  }
  return points
}

/** Curves are followed this closely for the test, in millimetres: a zone is not measured finer than that. */
const CLOSE = 0.1
/** Less shared area than this, in square millimetres, is a touch and not an overlap. */
const TOUCH = 0.05

/**
 * For every zone, whether any of the artwork lies on it. A zone is the rings of its
 * outline; one without rings is not on the tumbler and is never run into.
 *
 * A picture counts by its whole frame. One that has still to be warped is not where its
 * matrix says, so `outlineOf` tells where it will be.
 */
export function artworkOnZones(group: FlatGroup, zones: Pt[][][], outlineOf?: ImageOutline): boolean[] {
  const hit = zones.map(() => false)
  const boxes = zones.map((rings) => (rings.length > 0 ? boxOf(rings.flat()) : null))
  if (!boxes.some((b) => b !== null)) return hit
  const visit = (node: FlatNode): void => {
    if (node.type === 'group') {
      node.children.forEach(visit)
      return
    }
    let outline: Pt[] | null = null
    if (node.type === 'image') {
      outline = outlineOf ? outlineOf(node) : UNIT.map((p) => applyMatrix(node.matrix, p))
      if (!outline || outline.length < 3) return
    } else if (!node.style.fill && !(node.style.stroke && node.style.strokeWidth > 0)) {
      return
    }
    const box = outline ? boxOf(outline) : boxOf(pathPoints(node as FlatPath), node.type === 'path' && node.style.stroke ? node.style.strokeWidth / 2 : 0)
    let area: Region | null = null
    zones.forEach((rings, i) => {
      const zoneBox = boxes[i]
      if (hit[i] || !zoneBox || apart(box, zoneBox)) return
      area ??= outline ? unite([outline]) : regionOfArtwork({ type: 'group', children: [node] }, CLOSE)
      if (regionArea(overlap(area, rings)) > TOUCH) hit[i] = true
    })
  }
  visit(group)
  return hit
}
