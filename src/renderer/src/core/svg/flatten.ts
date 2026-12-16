/**
 * Turns a parsed SVG into a flat list of what a laser can use: cubic paths in
 * one coordinate system with plain fill and stroke, plus embedded images.
 * Transforms are applied, basic shapes become paths, <use> is expanded and the
 * style cascade is resolved. Group structure, ids and colours are kept so
 * layers still map to laser operations.
 */

import { type Subpath, emptyBox, boxIsEmpty, extendBox, mapSubpath } from '../bezier/cubic'
import { SHAPE_TAGS, shapeToSubpaths } from './shapes'
import { type CssRule, type StyleMap, computeStyle, parseCss, resolvePaint } from './style'
import { type Matrix, IDENTITY, applyMatrix, meanScale, multiply, parseTransform, scale, translate } from './transform'
import type { Diagnostic, FlatDoc, FlatGroup, FlatNode, PathStyle, Rect, SvgNode } from './types'
import { lengthToMm, lengthToPx } from './units'

const SKIP = new Set([
  'defs',
  'metadata',
  'title',
  'desc',
  'style',
  'script',
  'clippath',
  'mask',
  'pattern',
  'lineargradient',
  'radialgradient',
  'filter',
  'marker',
  'symbol',
  'foreignobject',
  'namedview'
])

const MESSAGES: Record<string, string> = {
  text: 'Live text was skipped. Convert text to outlines before exporting the SVG.',
  clip: 'Clipping masks are not applied, so clipped artwork appears whole.',
  mask: 'Masks are ignored.',
  filter: 'Filters and effects are ignored.',
  paint: 'Gradient and pattern fills were replaced with a solid colour.',
  'linked-image': 'Linked images were skipped. Embed images in the SVG instead of linking them.',
  'use-missing': 'A reused symbol could not be found and was skipped.'
}

class Diagnostics {
  private counts = new Map<string, number>()
  add(code: string): void {
    this.counts.set(code, (this.counts.get(code) ?? 0) + 1)
  }
  list(): Diagnostic[] {
    return [...this.counts.entries()].map(([code, count]) => ({ code, count, message: MESSAGES[code] ?? code }))
  }
}

interface Ctx {
  rules: CssRule[]
  ids: Map<string, SvgNode>
  diag: Diagnostics
}

function collectStyles(node: SvgNode, rules: CssRule[]): void {
  if (node.tag === 'style') rules.push(...parseCss(node.text, rules.length))
  for (const c of node.children) collectStyles(c, rules)
}

function indexIds(node: SvgNode, ids: Map<string, SvgNode>): void {
  if (node.attrs.id && !ids.has(node.attrs.id)) ids.set(node.attrs.id, node)
  for (const c of node.children) indexIds(c, ids)
}

function parseViewBox(text: string | undefined): Rect | null {
  if (!text) return null
  const n = text
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || !(n[2] > 0) || !(n[3] > 0)) return null
  return { x: n[0], y: n[1], width: n[2], height: n[3] }
}

function parseOpacity(text: string | undefined): number {
  if (text === undefined) return 1
  const v = text.trim().endsWith('%') ? parseFloat(text) / 100 : parseFloat(text)
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1
}

function pathStyle(style: StyleMap, matrix: Matrix, opacity: number, diag: Diagnostics): PathStyle | null {
  const fill = resolvePaint(style.fill, '#000000', style.color)
  const stroke = resolvePaint(style.stroke, null, style.color)
  if (fill.unsupported || stroke.unsupported) diag.add('paint')
  const k = meanScale(matrix)
  const strokeWidth = lengthToPx(style['stroke-width'], 1) * k
  let fillPaint = fill.paint
  let strokePaint = stroke.paint
  if (parseOpacity(style['fill-opacity']) === 0) fillPaint = null
  if (parseOpacity(style['stroke-opacity']) === 0 || !(strokeWidth > 0)) strokePaint = null
  if (!fillPaint && !strokePaint) return null

  const extra: Record<string, string> = {}
  for (const name of ['stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit']) {
    if (style[name] !== undefined) extra[name] = style[name]
  }
  const dash = style['stroke-dasharray']
  if (dash && dash !== 'none') {
    const parts = dash
      .split(/[\s,]+/)
      .map((p) => lengthToPx(p, NaN) * k)
      .filter((v) => Number.isFinite(v))
    if (parts.length > 0) extra['stroke-dasharray'] = parts.map((v) => +v.toFixed(4)).join(' ')
  }
  return {
    fill: fillPaint,
    stroke: strokePaint,
    strokeWidth,
    fillRule: style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
    opacity,
    extra
  }
}

/** Matrix that fits a viewBox into a width x height box (preserveAspectRatio xMidYMid meet). */
function viewBoxMatrix(vb: Rect, width: number, height: number): Matrix {
  const s = Math.min(width / vb.width, height / vb.height)
  return multiply(
    translate((width - vb.width * s) / 2, (height - vb.height * s) / 2),
    multiply(scale(s), translate(-vb.x, -vb.y))
  )
}

function walkChildren(
  node: SvgNode,
  matrix: Matrix,
  style: StyleMap,
  opacity: number,
  out: FlatGroup,
  ctx: Ctx,
  depth: number
): void {
  for (const c of node.children) walk(c, matrix, style, opacity, out, ctx, depth)
}

function walk(
  node: SvgNode,
  parentMatrix: Matrix,
  parentStyle: StyleMap,
  parentOpacity: number,
  out: FlatGroup,
  ctx: Ctx,
  depth: number
): void {
  const tag = node.tag
  if (SKIP.has(tag) || depth > 40) return
  const style = computeStyle(node, ctx.rules, parentStyle)
  if (style.display === 'none') return
  const matrix = multiply(parentMatrix, parseTransform(node.attrs.transform))
  const opacity = parentOpacity * parseOpacity(style.opacity)
  if (style['clip-path'] && style['clip-path'] !== 'none') ctx.diag.add('clip')
  if (style.mask && style.mask !== 'none') ctx.diag.add('mask')
  if (style.filter && style.filter !== 'none') ctx.diag.add('filter')
  const hidden = style.visibility === 'hidden' || style.visibility === 'collapse'

  const group = (): FlatGroup => ({
    type: 'group',
    id: node.attrs.id,
    label: node.attrs['inkscape:label'] ?? node.attrs['data-name'],
    children: []
  })
  const push = (g: FlatGroup): void => {
    if (g.children.length > 0) out.children.push(g)
  }

  if (tag === 'text') {
    ctx.diag.add('text')
    return
  }

  if (tag === 'use') {
    const ref = (node.attrs.href ?? '').replace(/^#/, '')
    const target = ctx.ids.get(ref)
    if (!target) {
      ctx.diag.add('use-missing')
      return
    }
    let m = multiply(matrix, translate(lengthToPx(node.attrs.x), lengthToPx(node.attrs.y)))
    const g = group()
    if (target.tag === 'symbol' || target.tag === 'svg') {
      const vb = parseViewBox(target.attrs.viewBox)
      const w = lengthToPx(node.attrs.width ?? target.attrs.width, NaN)
      const h = lengthToPx(node.attrs.height ?? target.attrs.height, NaN)
      if (vb && w > 0 && h > 0) m = multiply(m, viewBoxMatrix(vb, w, h))
      walkChildren(target, m, computeStyle(target, ctx.rules, style), opacity, g, ctx, depth + 1)
    } else {
      walk(target, m, style, opacity, g, ctx, depth + 1)
    }
    push(g)
    return
  }

  if (tag === 'image') {
    if (hidden) return
    const href = node.attrs.href ?? ''
    if (!href.startsWith('data:image/')) {
      ctx.diag.add('linked-image')
      return
    }
    const w = lengthToPx(node.attrs.width, NaN)
    const h = lengthToPx(node.attrs.height, NaN)
    if (!(w > 0) || !(h > 0)) return
    out.children.push({
      type: 'image',
      id: node.attrs.id,
      href,
      matrix: multiply(matrix, [w, 0, 0, h, lengthToPx(node.attrs.x), lengthToPx(node.attrs.y)]),
      opacity
    })
    return
  }

  if (SHAPE_TAGS.has(tag)) {
    if (hidden) return
    const ps = pathStyle(style, matrix, opacity, ctx.diag)
    if (!ps) return
    const subpaths: Subpath[] = shapeToSubpaths(node).map((sp) => mapSubpath(sp, (p) => applyMatrix(matrix, p)))
    if (subpaths.length === 0) return
    out.children.push({ type: 'path', id: node.attrs.id, subpaths, style: ps })
    return
  }

  if (tag === 'switch') {
    const first = node.children.find((c) => c.tag !== 'foreignobject')
    if (first) walk(first, matrix, style, opacity, out, ctx, depth + 1)
    return
  }

  // Groups, links, nested <svg> and anything unknown that has children.
  let m = matrix
  if (tag === 'svg') {
    m = multiply(m, translate(lengthToPx(node.attrs.x), lengthToPx(node.attrs.y)))
    const vb = parseViewBox(node.attrs.viewBox)
    const w = lengthToPx(node.attrs.width, NaN)
    const h = lengthToPx(node.attrs.height, NaN)
    if (vb && w > 0 && h > 0) m = multiply(m, viewBoxMatrix(vb, w, h))
  }
  const g = group()
  walkChildren(node, m, style, opacity, g, ctx, depth + 1)
  push(g)
}

/** Bounding box of everything drawn in a group. */
export function contentBox(node: FlatNode, box = emptyBox()): ReturnType<typeof emptyBox> {
  if (node.type === 'group') {
    for (const c of node.children) contentBox(c, box)
  } else if (node.type === 'path') {
    extendBox(box, node.subpaths)
  } else {
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1]
    ]) {
      const p = applyMatrix(node.matrix, { x, y })
      box.minX = Math.min(box.minX, p.x)
      box.maxX = Math.max(box.maxX, p.x)
      box.minY = Math.min(box.minY, p.y)
      box.maxY = Math.max(box.maxY, p.y)
    }
  }
  return box
}

export function flattenSvg(root: SvgNode): FlatDoc {
  const ctx: Ctx = { rules: [], ids: new Map(), diag: new Diagnostics() }
  collectStyles(root, ctx.rules)
  indexIds(root, ctx.ids)

  const rootGroup: FlatGroup = { type: 'group', id: root.attrs.id, children: [] }
  const rootStyle = computeStyle(root, ctx.rules, {})
  walkChildren(root, IDENTITY, rootStyle, parseOpacity(rootStyle.opacity), rootGroup, ctx, 0)

  const vb = parseViewBox(root.attrs.viewBox)
  const wPx = lengthToPx(root.attrs.width, NaN)
  const hPx = lengthToPx(root.attrs.height, NaN)
  let artboard: Rect
  if (vb) {
    artboard = vb
  } else if (wPx > 0 && hPx > 0) {
    artboard = { x: 0, y: 0, width: wPx, height: hPx }
  } else {
    const box = contentBox(rootGroup)
    artboard = boxIsEmpty(box)
      ? { x: 0, y: 0, width: 100, height: 100 }
      : { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY }
  }

  const wMm = lengthToMm(root.attrs.width)
  const hMm = lengthToMm(root.attrs.height)
  return {
    artboard,
    physicalMm: wMm !== null && hMm !== null ? { width: wMm, height: hMm } : null,
    root: rootGroup,
    diagnostics: ctx.diag.list()
  }
}

export function countPaths(node: FlatNode): { paths: number; images: number; segments: number } {
  const total = { paths: 0, images: 0, segments: 0 }
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') n.children.forEach(visit)
    else if (n.type === 'image') total.images++
    else {
      total.paths++
      for (const sp of n.subpaths) total.segments += sp.segs.length
    }
  }
  visit(node)
  return total
}
