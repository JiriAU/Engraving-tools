import { sAtTravel, travelAt, travelInSection } from '../machine'
import { diameterAt, diameterInSection, sectionBreaks, sectionIndexAt } from '../profile'
import type { MapContext, MapEval, WarpMap } from './types'

/**
 * Level (equal-arc) mapping.
 *
 * Every row of the artwork keeps its true width on the tumbler, and horizontal
 * lines stay on circles of constant height:
 *     s = sTop + Y,   arc = X - W/2,   phi = 2 arc / D(s)
 * The rotary needs u = arc * dRef / D(s) to produce that arc.
 */
export function createLevelMap(ctx: MapContext, width: number, height: number): WarpMap {
  const { profile, dRef, tilt, sTop } = ctx
  const x0 = travelAt(profile, sTop, tilt)
  const breaksY = sectionBreaks(profile, sTop, sTop + height).map((s) => s - sTop)
  const bandOf = (Y: number): number => sectionIndexAt(profile, sTop + Y)

  return {
    kind: 'level',
    width,
    height,
    breaksY,
    bandOf,
    eval(X: number, Y: number, band: number = bandOf(Y)): MapEval {
      const sec = profile.sections[band]
      const s = sTop + Y
      const d = diameterInSection(sec, s)
      const arc = X - width / 2
      const scale = dRef / d
      return {
        u: arc * scale,
        v: travelInSection(sec, s, tilt) - x0,
        ux: scale,
        uy: (arc * dRef * sec.k) / (d * d),
        vx: 0,
        vy: Math.cos(tilt - sec.beta)
      }
    },
    inverse(u: number, v: number) {
      const s = sAtTravel(profile, v + x0, tilt)
      const d = diameterAt(profile, s)
      return { X: width / 2 + (u * d) / dRef, Y: s - sTop }
    },
    surface(X: number, Y: number) {
      const s = sTop + Y
      return { phi: (2 * (X - width / 2)) / diameterAt(profile, s), s }
    }
  }
}
