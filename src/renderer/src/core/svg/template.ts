/**
 * Files the tool generates itself: the envelope frame for Illustrator, the
 * design template with guides, and a test pattern.
 */

import { type Pt, type Seg, type Subpath, lineSeg } from '../bezier/cubic'
import type { Layout } from '../geometry/layout'
import type { WarpMap } from '../geometry/mappings/types'
import { digitText } from './digits'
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
  if (layout.variant === 'continuous') {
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

/** The outline of a letter F, 2.5 units wide and 4 tall, with its top-left corner at (x, y). */
function letterF(x: number, y: number, u: number): Subpath {
  return polyline(
    [
      { x, y },
      { x: x + 2.5 * u, y },
      { x: x + 2.5 * u, y: y + 0.8 * u },
      { x: x + 0.9 * u, y: y + 0.8 * u },
      { x: x + 0.9 * u, y: y + 1.6 * u },
      { x: x + 2 * u, y: y + 1.6 * u },
      { x: x + 2 * u, y: y + 2.4 * u },
      { x: x + 0.9 * u, y: y + 2.4 * u },
      { x: x + 0.9 * u, y: y + 4 * u },
      { x, y: y + 4 * u }
    ],
    true
  )
}

/**
 * Test shape for a pattern, in millimetres: a square, a circle that should
 * stay round on the tumbler, and a letter F to show rotation and mirroring.
 */
export function testMotif(size: number): FlatDoc {
  const line = stroke('#000000', Math.min(0.3, size / 60))
  const inset = size * 0.04
  const c = size / 2
  const u = size * 0.085
  const root: FlatGroup = {
    type: 'group',
    id: 'test-shape',
    children: [
      path('square', rectPath(inset, inset, size - 2 * inset, size - 2 * inset), line),
      path('circle', ellipsePath(c, c, c - 2.5 * inset, c - 2.5 * inset), line),
      path('letter-f', [letterF(c - 1.25 * u, c - 2 * u, u)], fill('#000000'))
    ]
  }
  return { artboard: { x: 0, y: 0, width: size, height: size }, physicalMm: { width: size, height: size }, root, diagnostics: [] }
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
  const letter = letterF(cx - 1.25 * u, cy - 2 * u, u)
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

/** Settings for the seam test band. All lengths in mm of output (canvas) space. */
export interface SeamBandOptions {
  /** the rotary's reference diameter the file is made for */
  dRef: number
  /** distance between the lines when there are two; null for one line */
  secondLineAt: number | null
  /** reach of the ruler either side of zero */
  rulerReach?: number
  /** side of the stretch square and diameter of the circle */
  checkSize?: number
  /**
   * Width scale for the stretch square and circle at each line, dRef / d where
   * d is the tumbler diameter at that line, so they come out true when the
   * settings are right. One entry per line.
   */
  checkScale: number[]
}

export interface SeamBand {
  group: FlatGroup
  /** u extent and v extent of the band in output space */
  bounds: { uMin: number; uMax: number; vMin: number; vMax: number }
  /** v of each line, measured from the top of the file */
  lineV: number[]
  /** length of each line, from the ruler's start to the end pointer */
  length: number
  rulerReach: number
}

/**
 * A test band for proving the rotary settings, engraved on masking tape.
 *
 * Each line runs a little more than one turn. Its start carries a ruler with
 * millimetre ticks from -R to +R, numbered every 10; its end carries a pointer on the other side
 * of the line. When the line wraps round, the pointer lands on the ruler: at 0
 * when the settings are right, otherwise at the error in one turn, measured in
 * the file's own millimetres. See `dRefFromRulerReading`.
 *
 * Output space: u around the tumbler, v along it, v = 0 at the top of the file.
 */
export function seamTestBand(opts: SeamBandOptions): SeamBand {
  const R = opts.rulerReach ?? 10
  const S = opts.checkSize ?? 10
  const turn = Math.PI * opts.dRef
  const length = turn + R
  const pointerH = 5
  const labelH = 2
  const lineV = [pointerH + 1]
  if (opts.secondLineAt != null) lineV.push(lineV[0] + Math.max(opts.secondLineAt, S + 12))
  const thin = stroke('#000000', 0.15)
  const subs: Subpath[] = []
  const checks: Subpath[] = []

  lineV.forEach((v0, i) => {
    subs.push(
      polyline([
        { x: 0, y: v0 },
        { x: length, y: v0 }
      ])
    )
    // Ruler below the line, at the start.
    for (let k = 0; k <= 2 * R; k++) {
      const val = k - R
      const len = val === 0 ? 4 : val % 5 === 0 ? 2.5 : 1.5
      subs.push(
        polyline([
          { x: k, y: v0 },
          { x: k, y: v0 + len }
        ])
      )
      // Labels every 10 mm only: closer together they would run into each other.
      if (val % 10 === 0) subs.push(...digitText(String(val), k, v0 + 4.8, labelH, 'center'))
    }
    // Pointer above the line, at the end: a tall tick with an arrow head.
    subs.push(
      polyline([
        { x: length, y: v0 },
        { x: length, y: v0 - pointerH }
      ]),
      polyline(
        [
          { x: length, y: v0 },
          { x: length - 1, y: v0 - 2 },
          { x: length + 1, y: v0 - 2 }
        ],
        true
      )
    )
    // Stretch check halfway round: a square and a circle that are true size when the settings are right.
    const k = opts.checkScale[i] ?? 1
    const w = S * k
    const cx = length / 2
    const top = v0 + 2
    checks.push(...rectPath(cx - w - 2, top, w, S))
    checks.push(...ellipsePath(cx + 2 + w / 2, top + S / 2, w / 2, S / 2))
  })

  const vMax = lineV[lineV.length - 1] + Math.max(S + 3, 4.8 + labelH + 1)
  return {
    group: {
      type: 'group',
      id: 'seam-test-band',
      children: [path('ruler-lines', subs, thin), path('stretch-check', checks, thin)]
    },
    bounds: { uMin: -4, uMax: length + 2, vMin: 0, vMax },
    lineV,
    length,
    rulerReach: R
  }
}
