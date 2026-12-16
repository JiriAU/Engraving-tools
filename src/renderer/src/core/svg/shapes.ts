import { type Pt, type Seg, type Subpath, lineSeg } from '../bezier/cubic'
import { parsePathData } from './pathData'
import type { SvgNode } from './types'
import { lengthToPx } from './units'

/** Control-point distance for a quarter circle of radius 1. */
const KAPPA = 0.5522847498307936

function num(node: SvgNode, name: string, fallback = 0): number {
  return lengthToPx(node.attrs[name], fallback)
}

function polygon(points: Pt[], closed: boolean): Subpath[] {
  if (points.length < 2) return []
  const segs: Seg[] = []
  for (let i = 1; i < points.length; i++) segs.push(lineSeg(points[i - 1], points[i]))
  return [{ start: points[0], segs, closed }]
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): Subpath[] {
  if (!(rx > 0) || !(ry > 0)) return []
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return [
    {
      start: { x: cx + rx, y: cy },
      segs: [
        { c1: { x: cx + rx, y: cy + ky }, c2: { x: cx + kx, y: cy + ry }, p: { x: cx, y: cy + ry } },
        { c1: { x: cx - kx, y: cy + ry }, c2: { x: cx - rx, y: cy + ky }, p: { x: cx - rx, y: cy } },
        { c1: { x: cx - rx, y: cy - ky }, c2: { x: cx - kx, y: cy - ry }, p: { x: cx, y: cy - ry } },
        { c1: { x: cx + kx, y: cy - ry }, c2: { x: cx + rx, y: cy - ky }, p: { x: cx + rx, y: cy } }
      ],
      closed: true
    }
  ]
}

export function rectPath(x: number, y: number, w: number, h: number, rx = 0, ry = 0): Subpath[] {
  if (!(w > 0) || !(h > 0)) return []
  rx = Math.min(rx, w / 2)
  ry = Math.min(ry, h / 2)
  if (!(rx > 0) || !(ry > 0)) {
    return polygon(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h }
      ],
      true
    )
  }
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  const x1 = x + w
  const y1 = y + h
  const segs: Seg[] = []
  let cur: Pt = { x: x + rx, y }
  const line = (p: Pt): void => {
    segs.push(lineSeg(cur, p))
    cur = p
  }
  const curve = (c1: Pt, c2: Pt, p: Pt): void => {
    segs.push({ c1, c2, p })
    cur = p
  }
  const start = cur
  line({ x: x1 - rx, y })
  curve({ x: x1 - rx + kx, y }, { x: x1, y: y + ry - ky }, { x: x1, y: y + ry })
  line({ x: x1, y: y1 - ry })
  curve({ x: x1, y: y1 - ry + ky }, { x: x1 - rx + kx, y: y1 }, { x: x1 - rx, y: y1 })
  line({ x: x + rx, y: y1 })
  curve({ x: x + rx - kx, y: y1 }, { x, y: y1 - ry + ky }, { x, y: y1 - ry })
  line({ x, y: y + ry })
  curve({ x, y: y + ry - ky }, { x: x + rx - kx, y }, { x: x + rx, y })
  return [{ start, segs, closed: true }]
}

function parsePoints(text: string | undefined): Pt[] {
  if (!text) return []
  const n = text
    .trim()
    .split(/[\s,]+/)
    .filter((t) => t.length > 0)
    .map(Number)
  const pts: Pt[] = []
  for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i], y: n[i + 1] })
  return pts
}

export const SHAPE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])

/** Geometry of a basic shape element, in its own coordinate system. */
export function shapeToSubpaths(node: SvgNode): Subpath[] {
  switch (node.tag) {
    case 'path':
      return node.attrs.d ? parsePathData(node.attrs.d) : []
    case 'rect': {
      const hasRx = node.attrs.rx !== undefined && node.attrs.rx !== 'auto'
      const hasRy = node.attrs.ry !== undefined && node.attrs.ry !== 'auto'
      let rx = hasRx ? num(node, 'rx') : 0
      let ry = hasRy ? num(node, 'ry') : 0
      if (hasRx && !hasRy) ry = rx
      if (hasRy && !hasRx) rx = ry
      return rectPath(num(node, 'x'), num(node, 'y'), num(node, 'width'), num(node, 'height'), rx, ry)
    }
    case 'circle':
      return ellipsePath(num(node, 'cx'), num(node, 'cy'), num(node, 'r'), num(node, 'r'))
    case 'ellipse':
      return ellipsePath(num(node, 'cx'), num(node, 'cy'), num(node, 'rx'), num(node, 'ry'))
    case 'line':
      return polygon(
        [
          { x: num(node, 'x1'), y: num(node, 'y1') },
          { x: num(node, 'x2'), y: num(node, 'y2') }
        ],
        false
      )
    case 'polyline':
      return polygon(parsePoints(node.attrs.points), false)
    case 'polygon':
      return polygon(parsePoints(node.attrs.points), true)
    default:
      return []
  }
}
