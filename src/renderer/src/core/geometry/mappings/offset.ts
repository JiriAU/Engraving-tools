import { type ProfileModel, type ProfilePoint, buildProfile } from '../profile'
import { createLevelMap } from './levelArc'
import { createStickerMap } from './sticker'
import type { MapEval, WarpMap } from './types'

/**
 * A warp map moved to another place in the laser file.
 *
 * The level and sticker maps measure u from their own centre line and v from
 * their own top edge, so a copy of the artwork somewhere else on the tumbler
 * is the same map plus a shift: du turns the tumbler to the copy's angle, dv
 * moves the laser to the copy's top edge. dPhi is that angle, for surface().
 */
export function offsetMap(map: WarpMap, du: number, dv: number, dPhi: number): WarpMap {
  return {
    kind: map.kind,
    width: map.width,
    height: map.height,
    breaksY: map.breaksY,
    bandOf: (Y) => map.bandOf(Y),
    eval(X: number, Y: number, band?: number): MapEval {
      const e = map.eval(X, Y, band)
      e.u += du
      e.v += dv
      return e
    },
    inverse: (u, v) => map.inverse(u - du, v - dv),
    surface(X: number, Y: number) {
      const p = map.surface(X, Y)
      return { phi: p.phi + dPhi, s: p.s }
    }
  }
}

/**
 * A shifted level or sticker map as plain data. It can be posted to a worker
 * and rebuilt there with buildMap().
 */
export interface MapSpec {
  kind: 'level' | 'sticker'
  profilePoints: ProfilePoint[]
  /** diameter the rotary assumes */
  dRef: number
  /** tilt in radians */
  tilt: number
  /** surface distance from the rim to the top edge of the rectangle */
  sTop: number
  width: number
  height: number
  du: number
  dv: number
  dPhi: number
}

export function buildMapOn(profile: ProfileModel, spec: MapSpec): WarpMap {
  const ctx = { profile, dRef: spec.dRef, tilt: spec.tilt, sTop: spec.sTop }
  const inner =
    spec.kind === 'sticker' ? createStickerMap(ctx, spec.width, spec.height) : createLevelMap(ctx, spec.width, spec.height)
  return offsetMap(inner, spec.du, spec.dv, spec.dPhi)
}

export function buildMap(spec: MapSpec): WarpMap {
  return buildMapOn(buildProfile(spec.profilePoints), spec)
}
