import type { WarpMap } from './mappings/types'
import { type ProfileModel, diameterAt } from './profile'

/**
 * How large a small piece of the artwork is on the tumbler at a point of the
 * drawing, 1 being as drawn: the smaller of its sizes across and down. A logo is
 * kept as drawn. A wrap follows the diameter, so it is smaller toward the narrow end.
 */
export function surfaceScale(map: WarpMap, profile: ProfileModel, X: number, Y: number): number {
  const h = Math.min(0.5, map.width / 4, map.height / 4)
  if (!(h > 0)) return 1
  // measured inside the drawing, so its right and bottom edges are measured backwards
  const x = Math.min(Math.max(X, 0), map.width - h)
  const y = Math.min(Math.max(Y, 0), map.height - h)
  const p = map.surface(x, y)
  const across = map.surface(x + h, y)
  const down = map.surface(x, y + h)
  const d = diameterAt(profile, p.s)
  const length = (q: { phi: number; s: number }): number => Math.hypot(((q.phi - p.phi) * d) / 2, q.s - p.s)
  return Math.min(length(across), length(down)) / h
}
