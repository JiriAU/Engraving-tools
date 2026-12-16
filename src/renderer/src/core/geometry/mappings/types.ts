import type { ProfileModel } from '../profile'

/**
 * A warp map takes flat artwork coordinates to laser output coordinates.
 *
 * Artwork ("design") space: X to the right, Y down, origin at the top-left of
 * the design rectangle. The top edge (Y = 0) is the edge nearest the rim.
 *
 * Output space: u is the canvas distance that the rotary turns into rotation
 * (0 on the design's centre line), v is laser travel along the tumbler,
 * measured from the design's top edge.
 */
export interface MapEval {
  u: number
  v: number
  /** Jacobian: du/dX, du/dY, dv/dX, dv/dY */
  ux: number
  uy: number
  vx: number
  vy: number
}

export type MappingKind = 'level' | 'sticker' | 'angular' | 'conformal'

export interface WarpMap {
  kind: MappingKind
  /** design rectangle size */
  width: number
  height: number
  /** design Y values strictly inside (0, height) where the map has a kink */
  breaksY: number[]
  /** index of the smooth band containing Y */
  bandOf(Y: number): number
  /** Point and Jacobian. Pass the band explicitly to get one-sided values at a kink. */
  eval(X: number, Y: number, band?: number): MapEval
  inverse(u: number, v: number): { X: number; Y: number }
  /** Where a design point lands on the tumbler: angle from the centre line and surface distance from the rim. */
  surface(X: number, Y: number): { phi: number; s: number }
}

export interface MapContext {
  profile: ProfileModel
  /** diameter the rotary assumes */
  dRef: number
  /** tilt in radians */
  tilt: number
  /** surface distance from the rim to the design's top edge */
  sTop: number
}

export interface Bounds {
  uMin: number
  uMax: number
  vMin: number
  vMax: number
}

/** Output bounds of the design rectangle, found by walking its outline. */
export function mapBounds(map: WarpMap, samplesPerSide = 48): Bounds {
  const b: Bounds = { uMin: Infinity, uMax: -Infinity, vMin: Infinity, vMax: -Infinity }
  const add = (X: number, Y: number, band?: number): void => {
    const p = map.eval(X, Y, band)
    b.uMin = Math.min(b.uMin, p.u)
    b.uMax = Math.max(b.uMax, p.u)
    b.vMin = Math.min(b.vMin, p.v)
    b.vMax = Math.max(b.vMax, p.v)
  }
  const ys = [0, ...map.breaksY, map.height]
  for (let i = 0; i <= samplesPerSide; i++) {
    const t = i / samplesPerSide
    add(t * map.width, 0)
    add(t * map.width, map.height, map.bandOf(map.height - 1e-9))
    add(0, t * map.height)
    add(map.width, t * map.height)
  }
  for (const y of ys) {
    add(0, y)
    add(map.width, y)
  }
  return b
}
