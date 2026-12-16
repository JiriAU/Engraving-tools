/**
 * Files the tool generates itself: the envelope frame for Illustrator, the
 * design template with guides, and a test pattern.
 */

import { type Pt, type Seg, type Subpath, lineSeg } from '../bezier/cubic'
import type { Layout } from '../geometry/layout'
import type { WarpMap } from '../geometry/mappings/types'
import { bandPieces } from '../geometry/profile'
import { ellipsePath, rectPath } from './shapes'
import type { FlatDoc, FlatGroup, FlatPath, PathStyle } from './types'

function stroke(color: string, width: number, extra: Record<string, string> = {}): PathStyle {
  return { fill: null, stroke: color, strokeWidth: width, fillRule: 'nonzero', opacity: 1, extra }
}

function fill(color: string): PathStyle {
  return { fill: color, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
}

function path(id: string, subpaths: Subpath[], style: PathStyle): FlatPath {
  return { type: 'path', id, subpaths, style }
}

function polyline(points: Pt[], closed = false): Subpath {
  const segs: Seg[] = []
  for (let i = 1; i < points.length; i++) segs.push(lineSeg(points[i - 1], points[i]))
  return { start: points[0], segs, closed }
}

/**
 * The outline of the design rectangle after warping, as a path with exactly
 * four corner points and one cubic per side. Illustrator's "Make with Top
 * Object" needs exactly four anchors to behave predictably.
 *
 * Only available where each side is a single smooth curve (one section of the
 * tumbler); otherwise null.
 */
export function envelopeFrame(map: WarpMap): Subpath | null {
  if (map.breaksY.length > 0) return null
  const W = map.width
  const H = map.height
  const corners: [number, number][] = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H]
  ]
  // The whole rectangle lies in one smooth band; name it so edges on a section boundary use it too.
  const band = map.bandOf(H / 2)
  const segs: Seg[] = []
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = corners[i]
    const [x1, y1] = corners[(i + 1) % 4]
    const dx = (x1 - x0) / 3
    const dy = (y1 - y0) / 3
    const a = map.eval(x0, y0, band)
    const b = map.eval(x1, y1, band)
    segs.push({
      c1: { x: a.u + a.ux * dx + a.uy * dy, y: a.v + a.vx * dx + a.vy * dy },
      c2: { x: b.u - (b.ux * dx + b.uy * dy), y: b.v - (b.vx * dx + b.vy * dy) },
      p: { x: b.u, y: b.v }
    })
  }
  const s = map.eval(0, 0, band)
  segs[3].p = { x: s.u, y: s.v }
  return { start: { x: s.u, y: s.v }, segs, closed: true }
}

/** The frame as a group in output space. */
export function envelopeFrameGroup(map: WarpMap): FlatGroup | null {
  const frame = envelopeFrame(map)
  if (!frame) return null
  return {
    type: 'group',
    id: 'envelope-frame',
    children: [path('frame', [frame], stroke('#000000', 0.25))]
  }
}

/**
 * Left and right limit of the artwork that ends up on the tumbler in a simple
 * full wrap, as design X at each height. Outside it the artwork is cut at the
 * seam. Returns null when nothing is cut.
 */
function safeArea(layout: Layout): Subpath | null {
  if (layout.variant !== 'wrap' || !layout.clip) return null
  const W = layout.designW
  const left: Pt[] = []
  const right: Pt[] = []
  const pieces = bandPieces(layout.profile, layout.sTop, layout.sBottom)
  const add = (s: number, d: number): void => {
    const half = Math.min(W, Math.PI * d) / 2
    const y = s - layout.sTop
    left.push({ x: W / 2 - half, y })
    right.push({ x: W / 2 + half, y })
  }
  for (const p of pieces) add(p.sA, p.dA)
  const last = pieces[pieces.length - 1]
  add(last.sB, last.dB)
  if (left.every((p) => p.x < 1e-6)) return null
  return polyline([...left, ...right.reverse()], true)
}

/**
 * A blank design template in design millimetres: the artwork rectangle plus
 * guides. The guides sit in their own group so they can be deleted or hidden
 * before the artwork is exported.
 */
export function designTemplate(layout: Layout): FlatDoc {
  const W = layout.designW
  const H = layout.designH
  const guide = stroke('#00a0ff', 0.2)
  const dashed = stroke('#00a0ff', 0.2, { 'stroke-dasharray': '2 2' })
  const guides: FlatPath[] = [
    path(
      'centre-line',
      [
        polyline([
          { x: W / 2, y: 0 },
          { x: W / 2, y: H }
        ])
      ],
      dashed
    ),
    path(
      'middle-line',
      [
        polyline([
          { x: 0, y: H / 2 },
          { x: W, y: H / 2 }
        ])
      ],
      dashed
    )
  ]
  if (layout.variant !== 'logo') {
    // quarter turns: the sides of the tumbler when the centre faces you
    guides.push(
      path(
        'quarter-turns',
        [
          polyline([
            { x: W / 4, y: 0 },
            { x: W / 4, y: H }
          ]),
          polyline([
            { x: (3 * W) / 4, y: 0 },
            { x: (3 * W) / 4, y: H }
          ])
        ],
        dashed
      )
    )
  }
  const safe = safeArea(layout)
  if (safe) guides.push(path('safe-area', [safe], stroke('#ff3b30', 0.3)))

  const root: FlatGroup = {
    type: 'group',
    children: [
      { type: 'group', id: 'artwork', label: 'Artwork', children: [] },
      { type: 'group', id: 'guides', label: 'Guides - delete before export', children: guides },
      // The bounds rectangle keeps the artboard size when the file is used with an envelope.
      { type: 'group', id: 'bounds', label: 'Bounds', children: [path('bounds-rect', rectPath(0, 0, W, H), guide)] }
    ]
  }
  return { artboard: { x: 0, y: 0, width: W, height: H }, physicalMm: { width: W, height: H }, root, diagnostics: [] }
}

/**
 * Test artwork in design millimetres: a grid of squares, circles that should
 * stay round on the tumbler, and a letter F to show rotation and mirroring.
 */
export function testPattern(width: number, height: number): FlatDoc {
  const thin = stroke('#000000', 0.2)
  const step = Math.max(5, Math.round(Math.min(width, height) / 8 / 5) * 5)
  const lines: Subpath[] = []
  const cx = width / 2
  const cy = height / 2
  // grid lines measured out from the centre so the pattern is symmetric
  for (let x = cx % step; x <= width + 1e-9; x += step) {
    lines.push(
      polyline([
        { x, y: 0 },
        { x, y: height }
      ])
    )
  }
  for (let y = cy % step; y <= height + 1e-9; y += step) {
    lines.push(
      polyline([
        { x: 0, y },
        { x: width, y }
      ])
    )
  }
  const circles: Subpath[] = []
  const r = step * 0.9
  const nx = Math.max(1, Math.floor(width / (4 * step)))
  const ny = Math.max(1, Math.floor(height / (4 * step)))
  for (let i = -nx; i <= nx; i++) {
    for (let j = -ny; j <= ny; j++) {
      const x = cx + i * 2 * step
      const y = cy + j * 2 * step
      if (x - r < 0 || x + r > width || y - r < 0 || y + r > height) continue
      if (i === 0 && j === 0) continue
      circles.push(...ellipsePath(x, y, r, r))
    }
  }
  // Letter F, about 1.6 steps tall, centred.
  const u = step * 0.4
  const fx = cx - 1.25 * u
  const fy = cy - 2 * u
  const letter = polyline(
    [
      { x: fx, y: fy },
      { x: fx + 2.5 * u, y: fy },
      { x: fx + 2.5 * u, y: fy + 0.8 * u },
      { x: fx + 0.9 * u, y: fy + 0.8 * u },
      { x: fx + 0.9 * u, y: fy + 1.6 * u },
      { x: fx + 2 * u, y: fy + 1.6 * u },
      { x: fx + 2 * u, y: fy + 2.4 * u },
      { x: fx + 0.9 * u, y: fy + 2.4 * u },
      { x: fx + 0.9 * u, y: fy + 4 * u },
      { x: fx, y: fy + 4 * u }
    ],
    true
  )
  const root: FlatGroup = {
    type: 'group',
    id: 'test-pattern',
    children: [
      path('border', rectPath(0, 0, width, height), thin),
      path('grid', lines, thin),
      path('circles', circles, thin),
      path('letter-f', [letter], fill('#000000'))
    ]
  }
  return {
    artboard: { x: 0, y: 0, width, height },
    physicalMm: { width, height },
    root,
    diagnostics: []
  }
}

/**
 * A straight line along the rotation direction, for finding the reference
 * diameter of a roller rotary. Output space: u across, v along the tumbler.
 */
export function calibrationLine(length: number): FlatGroup {
  const tick = 3
  return {
    type: 'group',
    id: 'calibration-line',
    children: [
      path(
        'line',
        [
          polyline([
            { x: 0, y: tick },
            { x: length, y: tick }
          ]),
          polyline([
            { x: 0, y: 0 },
            { x: 0, y: 2 * tick }
          ]),
          polyline([
            { x: length, y: 0 },
            { x: length, y: 2 * tick }
          ])
        ],
        stroke('#000000', 0.2)
      )
    ]
  }
}
