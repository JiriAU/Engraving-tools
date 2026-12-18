/**
 * How the size of a wrap changes down the tumbler, read once into a table so
 * that a pattern can ask for it thousands of times.
 */

export interface ScaleProfile {
  /** the drawing comes out as drawn everywhere */
  flat: boolean
  /** size on the tumbler relative to the drawing, at a height of the sheet */
  at(y: number): number
  /** how far down the tumbler a height of the sheet lies, measured on the tumbler */
  down(y: number): number
}

const STEPS = 64

export const FLAT_SCALE: ScaleProfile = { flat: true, at: () => 1, down: (y) => y }

export function scaleProfile(height: number, scaleAt?: (y: number) => number): ScaleProfile {
  if (!scaleAt || !(height > 0)) return FLAT_SCALE
  const k: number[] = []
  for (let i = 0; i <= STEPS; i++) {
    const v = scaleAt((i / STEPS) * height)
    k.push(Number.isFinite(v) && v > 0 ? Math.min(20, Math.max(0.05, v)) : 1)
  }
  if (k.every((v) => Math.abs(v - 1) < 1e-4)) return FLAT_SCALE
  const step = height / STEPS
  const travelled = [0]
  for (let i = 1; i <= STEPS; i++) travelled.push(travelled[i - 1] + ((k[i - 1] + k[i]) / 2) * step)

  const place = (y: number): { i: number; t: number } => {
    const p = Math.min(STEPS, Math.max(0, y / step))
    const i = Math.min(STEPS - 1, Math.floor(p))
    return { i, t: p - i }
  }
  return {
    flat: false,
    at(y) {
      const { i, t } = place(y)
      return k[i] + (k[i + 1] - k[i]) * t
    },
    down(y) {
      // beyond the sheet the size is taken to stay what it is at the edge
      if (y < 0) return y * k[0]
      if (y > height) return travelled[STEPS] + (y - height) * k[STEPS]
      const { i, t } = place(y)
      return travelled[i] + (travelled[i + 1] - travelled[i]) * t
    }
  }
}
