/**
 * Spirograph curves: the line a pen draws through a hole in a toothed wheel
 * that rolls round inside (or outside) a toothed ring. With whole numbers of
 * teeth the line meets itself again after a whole number of turns.
 *
 * The curve is centred at (radius, radius) and scaled to the size asked for.
 */

import type { Pt } from '../bezier/cubic'
import type { ArtDraft, ArtLine } from './output'

export interface SpiroInput {
  diameter: number
  /** teeth of the fixed ring */
  ring: number
  /** teeth of the rolling wheel */
  wheel: number
  /** how far out the pen hole is, as a share of the wheel's radius: 0 at its middle, 1 at its rim */
  pen: number
  /** the wheel rolls round the outside of the ring */
  outside: boolean
  /** more copies of the curve, each turned a little further */
  copies: number
  /** room kept at the edge, so that a line of this thickness stays inside the size */
  line: number
}

/** Points along one turn of the wheel round the ring, at the least. */
const POINTS_PER_LOOP = 160
/** More points than this, all copies together, take too long to draw. */
export const MOST_POINTS = 120000

export function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a))
  b = Math.abs(Math.round(b))
  while (b) [a, b] = [b, a % b]
  return a
}

/** How many times the pen goes round before the line meets itself, and how many loops it draws. */
export function spiroCounts(ring: number, wheel: number): { turns: number; loops: number } {
  const g = gcd(ring, wheel) || 1
  return { turns: Math.round(wheel) / g, loops: Math.round(ring) / g }
}

export function spirograph(input: SpiroInput): ArtDraft & { lines: ArtLine[]; turns: number; loops: number } {
  const R = Math.round(input.ring)
  const r = Math.round(input.wheel)
  if (!(R >= 2 && r >= 1)) throw new Error('The ring and the wheel need teeth.')
  if (!input.outside && r >= R) throw new Error('A wheel rolling inside the ring has to have fewer teeth than the ring.')
  if (!(input.diameter > 0)) throw new Error('The curve needs a size.')
  const { turns, loops } = spiroCounts(R, r)
  const copies = Math.max(1, Math.round(input.copies))
  const steps = Math.max(POINTS_PER_LOOP, loops * POINTS_PER_LOOP)
  if (steps * copies > MOST_POINTS) throw new Error('That curve has too many loops to draw. Pick teeth that share a factor, or fewer copies.')
  const d = Math.max(0, input.pen) * r
  const k = input.outside ? (R + r) / r : (R - r) / r
  const span = input.outside ? R + r : R - r
  const raw: Pt[] = []
  for (let i = 0; i < steps; i++) {
    const t = (2 * Math.PI * turns * i) / steps
    raw.push(input.outside ? { x: span * Math.cos(t) - d * Math.cos(k * t), y: span * Math.sin(t) - d * Math.sin(k * t) } : { x: span * Math.cos(t) + d * Math.cos(k * t), y: span * Math.sin(t) - d * Math.sin(k * t) })
  }
  const reach = raw.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y)), 0)
  if (!(reach > 0)) throw new Error('With the pen in the middle of a wheel that size, the line is only a dot.')
  const radius = input.diameter / 2
  const scale = Math.max(0, radius - Math.max(0, input.line) / 2) / reach
  // copies are turned by a share of the gap between two loops, so they fall between them
  const step = (2 * Math.PI) / (loops * copies)
  const lines: ArtLine[] = []
  for (let c = 0; c < copies; c++) {
    const cos = Math.cos(c * step - Math.PI / 2)
    const sin = Math.sin(c * step - Math.PI / 2)
    lines.push({ points: raw.map((p) => ({ x: radius + scale * (p.x * cos - p.y * sin), y: radius + scale * (p.x * sin + p.y * cos) })), closed: true })
  }
  return { lines, turns, loops, bounds: { x: 0, y: 0, width: input.diameter, height: input.diameter } }
}
