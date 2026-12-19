/**
 * Packaging dielines: card boxes drawn flat, with the outline to cut and the
 * folds to score. Three kinds: a tuck-end box (four walls, a glue tab, a lid
 * on one end with a tuck that slides in, and dust flaps), a pillow box (two
 * curved walls whose ends fold in along curved scores) and a gift box (a
 * tray and a lid that fits over it, both with corner tabs glued inside).
 *
 * All sizes are inside sizes in millimetres. Each fold takes up about the
 * card's thickness, so the walls are drawn that much larger. Pictures are y
 * downward, as in an SVG file.
 */

import type { Pt } from '../bezier/cubic'
import { type Region, type Ring, circle, regionArea, regionBounds, subtract, unite } from '../shape/region'
import type { Rect } from '../svg/types'

export type BoxKind = 'tuck' | 'pillow' | 'gift'
/** Reverse tuck: the lids on opposite walls (the usual box). Straight tuck: both lids on the back. */
export type TuckEnds = 'reverse' | 'straight'

export interface DielineOptions {
  kind: BoxKind
  /** inside, across the front (tuck and gift boxes) */
  length: number
  /** inside, front to back (tuck and gift boxes) */
  width: number
  /** inside, top to bottom (tuck box), or the tray's height (gift box) */
  height: number
  /** the card */
  thickness: number
  tuck: TuckEnds
  /** a half-round notch for a thumb where the top tuck goes in */
  thumbNotch: boolean
  glueTab: number
  /** how far the tuck reaches down inside the front; 0 for a fitting length */
  tuckLength: number
  /** pillow box: across, along and its depth in the middle */
  pillowWidth: number
  pillowLength: number
  pillowDepth: number
  /** gift box: the lid's height, and the room between lid and tray */
  lidHeight: number
  play: number
  /** a space on the front for a logo; null for none */
  logo: { width: number; height: number } | null
}

export const DIELINE_DEFAULTS: DielineOptions = {
  kind: 'tuck',
  length: 60,
  width: 30,
  height: 90,
  thickness: 0.4,
  tuck: 'reverse',
  thumbNotch: true,
  glueTab: 12,
  tuckLength: 0,
  pillowWidth: 80,
  pillowLength: 140,
  pillowDepth: 30,
  lidHeight: 25,
  play: 1,
  logo: { width: 40, height: 40 }
}

export interface DielinePiece {
  name: string
  /** the outline to cut, with any holes */
  cut: Region
  /** fold lines to score, each a line of points */
  scores: Pt[][]
  /** the space kept for a logo, on the outside of the front */
  logo: Rect | null
  bounds: Rect
}

export interface Dieline {
  kind: BoxKind
  pieces: DielinePiece[]
  /** the box's outside size when folded: across, front to back, top to bottom */
  outside: { length: number; width: number; height: number }
  warnings: string[]
}

const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 }
]

/** Points on a circular arc from a to b, bulging `sag` to the left of a→b (negative for right). */
export function arcPoints(a: Pt, b: Pt, sag: number, step = 0.5): Pt[] {
  const c = Math.hypot(b.x - a.x, b.y - a.y)
  if (Math.abs(sag) < 1e-6 || c < 1e-9) return [a, b]
  // left normal of a→b in a y-down picture is (dy, -dx) turned; take the plain one and let the sign of sag pick the side
  const nx = (b.y - a.y) / c
  const ny = -(b.x - a.x) / c
  const m = { x: (a.x + b.x) / 2 + nx * sag, y: (a.y + b.y) / 2 + ny * sag }
  const s = Math.abs(sag)
  const r = (c * c) / (8 * s) + s / 2
  // the centre lies from the bulge point back along the normal by r
  const dir = Math.sign(sag)
  const cx = m.x - nx * dir * r
  const cy = m.y - ny * dir * r
  const a0 = Math.atan2(a.y - cy, a.x - cx)
  const am = Math.atan2(m.y - cy, m.x - cx)
  const wrap = (v: number): number => Math.atan2(Math.sin(v), Math.cos(v))
  // half the sweep, signed so that it runs through the bulge point
  const half = wrap(am - a0)
  const n = Math.max(6, Math.ceil((r * Math.abs(2 * half)) / step))
  const pts: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const t = a0 + (2 * half * i) / n
    pts.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) })
  }
  pts[0] = a
  pts[n] = b
  return pts
}

/** A closed shape from a polyline with its corners rounded by `r` (corners listed in `which`, or all). */
function rounded(points: Pt[], r: number, which?: number[]): Ring {
  const out: Ring = []
  const n = points.length
  for (let i = 0; i < n; i++) {
    const p = points[i]
    if (r <= 0 || (which && !which.includes(i))) {
      out.push(p)
      continue
    }
    const prev = points[(i - 1 + n) % n]
    const next = points[(i + 1) % n]
    const l1 = Math.hypot(prev.x - p.x, prev.y - p.y)
    const l2 = Math.hypot(next.x - p.x, next.y - p.y)
    const rr = Math.min(r, l1 / 2, l2 / 2)
    const a = { x: p.x + ((prev.x - p.x) / l1) * rr, y: p.y + ((prev.y - p.y) / l1) * rr }
    const b = { x: p.x + ((next.x - p.x) / l2) * rr, y: p.y + ((next.y - p.y) / l2) * rr }
    // a quarter-ish curve from a to b, pulled towards the corner
    const steps = 8
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const u = 1 - t
      out.push({ x: u * u * a.x + 2 * u * t * p.x + t * t * b.x, y: u * u * a.y + 2 * u * t * p.y + t * t * b.y })
    }
  }
  return out
}

function finish(name: string, parts: Ring[], holes: Ring[], scores: Pt[][], logo: Rect | null): DielinePiece {
  let cut = unite(...parts.map((r) => [r]))
  if (holes.length) cut = subtract(cut, holes.map((h) => h))
  const bounds = regionBounds(cut)
  if (!bounds || regionArea(cut) <= 0) throw new Error('The box came out empty. Check its sizes.')
  return { name, cut, scores, logo, bounds }
}

function logoOn(panel: Rect, logo: DielineOptions['logo'], margin: number): Rect | null {
  if (!logo) return null
  const w = Math.min(logo.width, panel.width - 2 * margin)
  const h = Math.min(logo.height, panel.height - 2 * margin)
  if (w <= 1 || h <= 1) return null
  return { x: panel.x + (panel.width - w) / 2, y: panel.y + (panel.height - h) / 2, width: w, height: h }
}

/** The closures on one end of a tuck box: a lid with its tuck on `lidPanel`, dust flaps on the side walls. */
function tuckEnd(
  out: { parts: Ring[]; scores: Pt[][] },
  y0: number,
  dir: -1 | 1,
  lidPanel: [number, number],
  sides: [number, number][],
  lidDepth: number,
  tuck: number,
  flap: number,
  t: number
): void {
  const [a, b] = lidPanel
  const y = (d: number): number => y0 + dir * d
  // the lid, then the tuck narrowed by a step at each end so it slides in between the side walls
  const inset = Math.min(t + 0.5, (b - a) / 6)
  out.parts.push(rect(a, y0, b, y(lidDepth)))
  out.parts.push(rounded([{ x: a + inset, y: y(lidDepth) }, { x: a + inset, y: y(lidDepth + tuck) }, { x: b - inset, y: y(lidDepth + tuck) }, { x: b - inset, y: y(lidDepth) }], Math.min(tuck * 0.7, (b - a) / 4), [1, 2]))
  out.scores.push([{ x: a, y: y0 }, { x: b, y: y0 }])
  out.scores.push([{ x: a + inset, y: y(lidDepth) }, { x: b - inset, y: y(lidDepth) }])
  // dust flaps: kept clear of the lid and tapered, so they fold in under it
  for (const [c, d] of sides) {
    const gap = Math.max(0.5, t)
    const taper = Math.min(flap * 0.35, (d - c) * 0.25)
    out.parts.push(rounded([{ x: c + gap, y: y0 }, { x: c + gap + taper, y: y(flap) }, { x: d - gap - taper, y: y(flap) }, { x: d - gap, y: y0 }], Math.min(4, flap / 3), [1, 2]))
    out.scores.push([{ x: c + gap, y: y0 }, { x: d - gap, y: y0 }])
  }
}

function tuckBox(o: DielineOptions, warnings: string[]): Dieline {
  const t = Math.max(0, o.thickness)
  const L = o.length + t
  const W = o.width + t
  const H = o.height + 2 * t
  if (!(o.length > 0 && o.width > 0 && o.height > 0)) throw new Error('Give the box a length, width and height.')
  const g = Math.max(3, Math.min(o.glueTab, L * 0.9))
  // walls left to right: back, side, front, side, then the glue tab
  const xs = [0, L, L + W, 2 * L + W, 2 * L + 2 * W]
  const back: [number, number] = [xs[0], xs[1]]
  const side1: [number, number] = [xs[1], xs[2]]
  const front: [number, number] = [xs[2], xs[3]]
  const side2: [number, number] = [xs[3], xs[4]]
  const out = { parts: [rect(0, 0, xs[4], H)] as Ring[], scores: [] as Pt[][] }
  const taper = Math.min(g, H / 4)
  out.parts.push([{ x: xs[4], y: 0 }, { x: xs[4] + g, y: taper }, { x: xs[4] + g, y: H - taper }, { x: xs[4], y: H }])
  for (const x of xs.slice(1)) out.scores.push([{ x, y: 0 }, { x, y: H }])

  const tuck = o.tuckLength > 0 ? o.tuckLength : Math.max(8, Math.min(20, W * 0.6, H / 4))
  const flap = Math.max(5, Math.min(L / 2 - t, W * 0.8))
  // top: the lid on the back, tucked in at the front
  tuckEnd(out, 0, -1, back, [side1, side2], W, tuck, flap, t)
  // bottom: on the front (reverse tuck) or the back too (straight tuck)
  tuckEnd(out, H, 1, o.tuck === 'reverse' ? front : back, [side1, side2], W, tuck, flap, t)

  const holes: Ring[] = []
  if (o.thumbNotch) {
    const r = Math.max(3, Math.min(10, L / 5, H / 6))
    holes.push(circle((front[0] + front[1]) / 2, 0, r, 0.05))
  }
  if (tuck > W * 1.2) warnings.push('The tuck is longer than the box is deep: it may not go in straight.')
  if (tuck > H / 2) warnings.push('The tucks reach more than half way down the box.')
  if (g > W) warnings.push('The glue tab is wider than the side wall it is glued to.')
  if (L < 3 * t + 10 || W < 3 * t + 5) warnings.push('The box is very small for this card: the folds will not be crisp.')
  const panel = { x: front[0], y: 0, width: front[1] - front[0], height: H }
  const piece = finish('tuck box', out.parts, holes, out.scores, logoOn(panel, o.logo, 4))
  return { kind: 'tuck', pieces: [piece], outside: { length: L + t, width: W + t, height: H }, warnings }
}

/** The arc length of a circular arc across a chord `c` with sagitta `s`. */
export function arcLength(c: number, s: number): number {
  if (s <= 1e-9) return c
  const r = (c * c) / (8 * s) + s / 2
  return 2 * r * Math.asin(Math.min(1, c / (2 * r)))
}

function pillowBox(o: DielineOptions, warnings: string[]): Dieline {
  const t = Math.max(0, o.thickness)
  const across = o.pillowWidth
  const depth = o.pillowDepth
  const long = o.pillowLength
  if (!(across > 0 && depth > 0 && long > 0)) throw new Error('Give the pillow box a width, length and depth.')
  if (depth >= across) throw new Error('A pillow box has to be wider than it is deep.')
  // each wall curves across the width, as an arc that bulges half the depth
  const P = arcLength(across, depth / 2) + t
  // the ends fold in along arcs that bulge as deep as the wall bulges, so the
  // crease lies in a plane at about 45 degrees and the two ends close flat
  const sag = Math.min(depth / 2, P * 0.45, long / 4)
  const g = Math.max(3, Math.min(o.glueTab, P * 0.5))
  const parts: Ring[] = [rect(0, 0, 2 * P, long)]
  const scores: Pt[][] = []
  for (const x0 of [0, P]) {
    for (const [y, out] of [
      [0, -1],
      [long, 1]
    ] as const) {
      const a = { x: x0, y }
      const b = { x: x0 + P, y }
      // the cut bulges outward, the score bulges inward by as much
      const cutArc = arcPoints(a, b, out === -1 ? sag : -sag)
      parts.push(cutArc)
      scores.push(arcPoints(a, b, out === -1 ? -sag : sag))
    }
  }
  scores.push([{ x: P, y: 0 }, { x: P, y: long }])
  // the glue tab along the second wall, kept clear of the curved ends
  const taper = Math.min(g, long / 4)
  parts.push([{ x: 2 * P, y: sag }, { x: 2 * P + g, y: sag + taper }, { x: 2 * P + g, y: long - sag - taper }, { x: 2 * P, y: long - sag }])
  scores.push([{ x: 2 * P, y: 0 }, { x: 2 * P, y: long }])
  if (long < 4 * sag) warnings.push('The box is short for its depth: the curved ends will meet in the middle.')
  if (depth < 6 * t) warnings.push('The box is very flat for this card: the curved folds may crack.')
  const panel = { x: 0, y: sag, width: P, height: long - 2 * sag }
  const piece = finish('pillow box', parts, [], scores, logoOn(panel, o.logo, 4))
  return { kind: 'pillow', pieces: [piece], outside: { length: across + t, width: depth + 2 * t, height: long }, warnings }
}

/** A tray: a floor, four walls, and a tab at each end of the long walls that is glued inside the short walls. */
function tray(name: string, length: number, width: number, height: number, t: number, logo: DielineOptions['logo']): DielinePiece {
  const Fl = length + t
  const Fw = width + t
  const H = height + t
  const parts: Ring[] = [rect(0, 0, Fl, Fw), rect(0, -H, Fl, 0), rect(0, Fw, Fl, Fw + H), rect(-H, 0, 0, Fw), rect(Fl, 0, Fl + H, Fw)]
  const scores: Pt[][] = [
    [{ x: 0, y: 0 }, { x: Fl, y: 0 }],
    [{ x: 0, y: Fw }, { x: Fl, y: Fw }],
    [{ x: 0, y: 0 }, { x: 0, y: Fw }],
    [{ x: Fl, y: 0 }, { x: Fl, y: Fw }]
  ]
  // corner tabs on the long walls, clear of the short walls by the card's thickness
  const gap = Math.max(0.5, t)
  const reach = Math.max(4, Math.min(H * 0.8, Fw / 2 - 2))
  const k = Math.min(reach * 0.4, (H - gap) / 4)
  for (const [x, s] of [
    [0, -1],
    [Fl, 1]
  ] as const) {
    for (const [yNear, yFar] of [
      [-gap, -H],
      [Fw + gap, Fw + H]
    ] as const) {
      const d = yFar > yNear ? 1 : -1
      parts.push([{ x, y: yNear }, { x: x + s * reach, y: yNear + d * k }, { x: x + s * reach, y: yFar - d * k }, { x, y: yFar }])
      scores.push([{ x, y: yNear }, { x, y: yFar }])
    }
  }
  return finish(name, parts, [], scores, logoOn({ x: 0, y: 0, width: Fl, height: Fw }, logo, 4))
}

function giftBox(o: DielineOptions, warnings: string[]): Dieline {
  const t = Math.max(0, o.thickness)
  if (!(o.length > 0 && o.width > 0 && o.height > 0)) throw new Error('Give the box a length, width and height.')
  const lidH = Math.max(5, Math.min(o.lidHeight, o.height + t))
  const base = tray('gift box base', o.length, o.width, o.height, t, null)
  // the lid fits over the tray: its inside is the tray's outside and the play
  const lidL = o.length + 2 * t + o.play
  const lidW = o.width + 2 * t + o.play
  const lid = tray('gift box lid', lidL, lidW, lidH, t, o.logo)
  if (o.play < 0.2) warnings.push('With so little room the lid may not go over the tray.')
  if (o.lidHeight > o.height) warnings.push('The lid is as tall as the tray.')
  return { kind: 'gift', pieces: [base, lid], outside: { length: lidL + 2 * t, width: lidW + 2 * t, height: o.height + 2 * t }, warnings }
}

export function makeDieline(o: DielineOptions): Dieline {
  const warnings: string[] = []
  if (!(o.thickness >= 0 && o.thickness < 3)) throw new Error('Card is between 0 and 3 mm thick.')
  if (o.kind === 'pillow') return pillowBox(o, warnings)
  if (o.kind === 'gift') return giftBox(o, warnings)
  return tuckBox(o, warnings)
}

/** Whether a piece fits a sheet either way round, with `margin` kept free. */
export function fitsSheet(piece: DielinePiece, sheet: { width: number; height: number }, margin: number): boolean {
  const w = piece.bounds.width + 2 * margin
  const h = piece.bounds.height + 2 * margin
  return (w <= sheet.width && h <= sheet.height) || (h <= sheet.width && w <= sheet.height)
}
