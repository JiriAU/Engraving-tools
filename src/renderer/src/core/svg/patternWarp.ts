/**
 * Pattern wrap: every copy of a shape is placed in its own rectangle and
 * warped through its own map, then all copies are gathered into one file.
 */

import { clipSubpaths } from '../bezier/clipRect'
import type { Subpath } from '../bezier/cubic'
import { type WarpOptions, DEFAULT_WARP, warpSubpath } from '../bezier/warpFit'
import type { Layout } from '../geometry/layout'
import type { MapSpec } from '../geometry/mappings/offset'
import type { WarpMap } from '../geometry/mappings/types'
import type { PatternCopy } from '../geometry/pattern'
import { type FitBox, type WarpResult, fitMatrix, sourceRect, transformGroup, warpNodes } from './document'
import { rectPath } from './shapes'
import { type Matrix, multiply, translate } from './transform'
import type { FlatDoc, FlatGroup, FlatImage, FlatNode, Rect } from './types'

/** An image waiting to be warped as pixels, with the map that applies to it. */
export interface PendingImage {
  /** the node as it stands in the warped tree; its matrix is still in the rectangle the map starts from */
  node: FlatImage
  map: WarpMap
  /** the same map as plain data; null means the layout's own map */
  spec: MapSpec | null
}

export interface PatternWarp extends WarpResult {
  images: PendingImage[]
}

/** From a shape's own coordinates to its copy's rectangle: fitted, turned about its centre. */
export function copyMatrix(source: Rect, copy: PatternCopy): Matrix {
  const cos = Math.cos(copy.rotation)
  const sin = Math.sin(copy.rotation)
  const turned: Matrix = [cos, sin, -sin, cos, 0, 0]
  return multiply(
    translate(copy.cellW / 2, copy.cellH / 2),
    multiply(turned, multiply(translate(-copy.width / 2, -copy.height / 2), fitMatrix(source, copy.width, copy.height, 'contain')))
  )
}

/** The same shape appears many times, so the ids it came with cannot be kept. */
function withoutIds(node: FlatNode): FlatNode {
  if (node.type === 'group') return { type: 'group', label: node.label, children: node.children.map(withoutIds) }
  return { ...node, id: undefined }
}

interface Source {
  root: FlatGroup
  rect: Rect
}

function sourcesOf(shapes: FlatDoc[], box: FitBox): Source[] {
  return shapes.map((doc) => ({ root: withoutIds(doc.root) as FlatGroup, rect: sourceRect(doc, box) }))
}

/**
 * The laser output of a pattern. `shapes` are indexed by each copy's `shape`.
 * A copy cut at the seam arrives here as two copies one turn apart; the seam
 * limits of the layout remove the part of each that the other one supplies.
 */
export function warpPattern(shapes: FlatDoc[], layout: Layout, box: FitBox, opts: WarpOptions = DEFAULT_WARP): PatternWarp {
  const pattern = layout.pattern
  if (!pattern || shapes.length === 0) return { root: { type: 'group', children: [] }, segments: 0, images: [] }
  const sources = sourcesOf(shapes, box)
  const images: PendingImage[] = []
  const children: FlatNode[] = []
  let segments = 0
  for (const copy of pattern.copies) {
    const source = sources[copy.shape] ?? sources[0]
    const placed = transformGroup(source.root, copyMatrix(source.rect, copy))
    const warped = warpNodes(placed, copy.map, layout.clip, opts, (image) => {
      // one node per copy: the warped pixels are looked up by node
      const node = { ...image }
      images.push({ node, map: copy.map, spec: copy.spec })
      return node
    })
    segments += warped.segments
    if (warped.root.children.length === 0) continue
    children.push({
      type: 'group',
      id: `copy-${copy.number}${copy.turn === 0 ? '' : '-b'}`,
      children: warped.root.children
    })
  }
  return { root: { type: 'group', id: 'pattern', children }, segments, images }
}

/**
 * What the laser would engrave without any correction: every copy at its
 * place, flat, at its drawn size. Copies across the seam are left whole; the
 * 3D preview repeats the texture, which wraps them.
 */
export function flatPattern(shapes: FlatDoc[], layout: Layout, box: FitBox): FlatGroup {
  const pattern = layout.pattern
  if (!pattern || shapes.length === 0) return { type: 'group', children: [] }
  const sources = sourcesOf(shapes, box)
  const children: FlatNode[] = []
  for (const copy of pattern.copies) {
    if (copy.turn !== 0) continue
    const source = sources[copy.shape] ?? sources[0]
    const top = copy.map.eval(copy.cellW / 2, 0)
    const m = multiply(translate(top.u - copy.cellW / 2, top.v), copyMatrix(source.rect, copy))
    children.push(...transformGroup(source.root, m).children)
  }
  return { type: 'group', children }
}

/** The shapes of a pattern side by side at the given sizes, for showing what was loaded. */
export function shapeStrip(
  shapes: FlatDoc[],
  sizes: { w: number; h: number }[],
  box: FitBox
): { root: FlatGroup; width: number; height: number } {
  const height = sizes.reduce((m, s) => Math.max(m, s.h), 0)
  const gap = sizes.reduce((m, s) => Math.max(m, s.w, s.h), 0) * 0.15
  const children: FlatNode[] = []
  let x = 0
  shapes.forEach((doc, i) => {
    const size = sizes[i]
    if (!size) return
    const fit = fitMatrix(sourceRect(doc, box), size.w, size.h, 'contain')
    children.push(...transformGroup(withoutIds(doc.root) as FlatGroup, multiply(translate(x, (height - size.h) / 2), fit)).children)
    x += size.w + gap
  })
  return { root: { type: 'group', children }, width: Math.max(0, x - gap), height }
}

/** The warped outline of every copy's rectangle, cut at the seam. */
export function copyOutlines(layout: Layout): Subpath[] {
  const pattern = layout.pattern
  if (!pattern) return []
  const out: Subpath[] = []
  for (const copy of pattern.copies) {
    let outline = [warpSubpath(copy.map, rectPath(0, 0, copy.cellW, copy.cellH)[0])]
    if (layout.clip) {
      outline = clipSubpaths(outline, 'x', layout.clip.uMin, layout.clip.uMax, 'stroke')
      outline = clipSubpaths(outline, 'y', layout.clip.vMin, layout.clip.vMax, 'stroke')
    }
    out.push(...outline)
  }
  return out
}
