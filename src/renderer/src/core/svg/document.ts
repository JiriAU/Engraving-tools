/**
 * Placing artwork in the design rectangle and warping it to laser output.
 */

import { type ClipMode, clipSubpaths } from '../bezier/clipRect'
import { type Subpath, boxIsEmpty, mapSubpath } from '../bezier/cubic'
import { type WarpOptions, DEFAULT_WARP, warpSubpaths } from '../bezier/warpFit'
import type { Layout } from '../geometry/layout'
import type { Bounds, WarpMap } from '../geometry/mappings/types'
import { contentBox } from './flatten'
import { type Matrix, applyMatrix, meanScale, multiply } from './transform'
import type { FlatDoc, FlatGroup, FlatImage, FlatNode, FlatPath, Rect } from './types'

export type FitMode = 'contain' | 'stretch'
export type FitBox = 'artboard' | 'content'

/** Matrix that places a source rectangle into the design rectangle (0,0)-(width,height). */
export function fitMatrix(src: Rect, width: number, height: number, mode: FitMode): Matrix {
  if (mode === 'stretch') {
    const sx = width / src.width
    const sy = height / src.height
    return [sx, 0, 0, sy, -src.x * sx, -src.y * sy]
  }
  const s = Math.min(width / src.width, height / src.height)
  return [s, 0, 0, s, (width - src.width * s) / 2 - src.x * s, (height - src.height * s) / 2 - src.y * s]
}

/** Apply an affine matrix to every path and image in a group. */
export function transformGroup(group: FlatGroup, m: Matrix): FlatGroup {
  const k = meanScale(m)
  const visit = (n: FlatNode): FlatNode => {
    if (n.type === 'group') return { ...n, children: n.children.map(visit) }
    if (n.type === 'image') return { ...n, matrix: multiply(m, n.matrix) }
    const extra = { ...n.style.extra }
    if (extra['stroke-dasharray']) {
      extra['stroke-dasharray'] = extra['stroke-dasharray']
        .split(' ')
        .map((v) => +(Number(v) * k).toFixed(4))
        .join(' ')
    }
    return {
      ...n,
      subpaths: n.subpaths.map((sp) => mapSubpath(sp, (p) => applyMatrix(m, p))),
      style: { ...n.style, strokeWidth: n.style.strokeWidth * k, extra }
    }
  }
  return visit(group) as FlatGroup
}

export interface Placement {
  /** artwork in design millimetres */
  root: FlatGroup
  /** from file coordinates to design millimetres */
  matrix: Matrix
  /** the source rectangle that was fitted */
  source: Rect
}

export function sourceRect(doc: FlatDoc, box: FitBox): Rect {
  if (box === 'content') {
    const b = contentBox(doc.root)
    if (!boxIsEmpty(b) && b.maxX > b.minX && b.maxY > b.minY) {
      return { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY }
    }
  }
  return doc.artboard
}

export function placeDocument(doc: FlatDoc, width: number, height: number, fit: FitMode, box: FitBox): Placement {
  const source = sourceRect(doc, box)
  const matrix = fitMatrix(source, width, height, fit)
  return { root: transformGroup(doc.root, matrix), matrix, source }
}

export interface WarpResult {
  /** paths in output space (u across, v along the tumbler); images are left in design space */
  root: FlatGroup
  segments: number
}

/** True when every control point, and so every curve, lies inside the limits. */
function allInside(subpaths: Subpath[], clip: Bounds): boolean {
  const ok = (p: { x: number; y: number }): boolean =>
    p.x >= clip.uMin && p.x <= clip.uMax && p.y >= clip.vMin && p.y <= clip.vMax
  for (const sp of subpaths) {
    if (!ok(sp.start)) return false
    for (const s of sp.segs) if (!ok(s.c1) || !ok(s.c2) || !ok(s.p)) return false
  }
  return true
}

function cut(subpaths: Subpath[], clip: Bounds, mode: ClipMode): Subpath[] {
  const across = clipSubpaths(subpaths, 'x', clip.uMin, clip.uMax, mode)
  return clipSubpaths(across, 'y', clip.vMin, clip.vMax, mode)
}

/**
 * Warp a group through a map and, when limits are given, cut it to them.
 *
 * A filled shape that is cut is closed along the cut. If it also has a stroke
 * the stroke becomes a path of its own, cut open, so that no stroke is drawn
 * along the seam. Images go through `onImage` (unchanged without it): they are
 * warped later, as pixels.
 */
export function warpNodes(
  group: FlatGroup,
  map: WarpMap,
  clip: Bounds | null,
  opts: WarpOptions = DEFAULT_WARP,
  onImage?: (image: FlatImage) => FlatNode | null
): WarpResult {
  let segments = 0
  const count = (subpaths: Subpath[]): void => {
    for (const sp of subpaths) segments += sp.segs.length
  }
  const visit = (n: FlatNode): FlatNode[] => {
    if (n.type === 'group') {
      const children = n.children.flatMap(visit)
      return children.length > 0 ? [{ ...n, children }] : []
    }
    if (n.type === 'image') {
      const image = onImage ? onImage(n) : n
      return image ? [image] : []
    }
    const warped: Subpath[] = warpSubpaths(map, n.subpaths, opts)
    if (!clip || allInside(warped, clip)) {
      count(warped)
      return [{ ...n, subpaths: warped }]
    }
    const out: FlatPath[] = []
    if (n.style.fill) {
      const filled = cut(warped, clip, 'fill')
      // control points lay outside but the curves did not: nothing was cut
      if (filled.length === warped.length && filled.every((sp, i) => sp === warped[i])) {
        count(warped)
        return [{ ...n, subpaths: warped }]
      }
      const open = n.style.stroke ? cut(warped, clip, 'stroke') : []
      if (filled.length > 0) {
        out.push({ ...n, subpaths: filled, style: n.style.stroke ? { ...n.style, stroke: null, strokeWidth: 0 } : n.style })
      }
      if (open.length > 0) {
        out.push({ ...n, id: n.id ? `${n.id}-stroke` : undefined, subpaths: open, style: { ...n.style, fill: null } })
      }
    } else {
      const open = cut(warped, clip, 'stroke')
      if (open.length > 0) out.push({ ...n, subpaths: open })
    }
    for (const p of out) count(p.subpaths)
    return out
  }
  const root = (visit(group)[0] as FlatGroup | undefined) ?? { type: 'group', children: [] }
  return { root, segments }
}

/**
 * Warp placed artwork to laser output. Paths are warped and, for wraps, cut at
 * the seam. Images are passed through untouched for the raster stage.
 */
export function warpGroup(placed: FlatGroup, layout: Layout, opts: WarpOptions = DEFAULT_WARP): WarpResult {
  return warpNodes(placed, layout.map, layout.clip, opts)
}

/** All images in a group, in drawing order. */
export function collectImages(group: FlatGroup): Extract<FlatNode, { type: 'image' }>[] {
  const out: Extract<FlatNode, { type: 'image' }>[] = []
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') n.children.forEach(visit)
    else if (n.type === 'image') out.push(n)
  }
  visit(group)
  return out
}

/** Replace images using a lookup; images mapped to null are dropped. */
export function replaceImages(
  group: FlatGroup,
  replace: (img: Extract<FlatNode, { type: 'image' }>) => FlatNode | null
): FlatGroup {
  const visit = (n: FlatNode): FlatNode | null => {
    if (n.type === 'group') {
      return { ...n, children: n.children.map(visit).filter((c): c is FlatNode => c !== null) }
    }
    if (n.type === 'image') return replace(n)
    return n
  }
  return visit(group) as FlatGroup
}
