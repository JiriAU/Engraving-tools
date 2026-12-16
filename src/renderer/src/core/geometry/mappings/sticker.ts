import { sAtTravel, travelAt, travelInSection } from '../machine'
import { type ProfileModel, type Section, diameterInSection, sectionAt } from '../profile'
import type { MapContext, MapEval, WarpMap } from './types'

const FLAT = 1e-9

/**
 * Sticker (isometric) mapping.
 *
 * The artwork is laid on the cone the way a flat decal would lie: no stretch
 * and no shear anywhere. A cone unrolls into a flat fan around its apex, so
 * the artwork is placed on that fan with its centre on the centre line.
 *
 * rhoC is the signed distance along the surface from the artwork centre to the
 * apex: positive when the apex is further from the rim (the section narrows).
 *
 * Valid inside one section only; see stickerFits().
 */
export function createStickerMap(ctx: MapContext, width: number, height: number): WarpMap {
  const { profile, dRef, tilt, sTop } = ctx
  const sC = sTop + height / 2
  const sec = sectionAt(profile, sC)
  const sigma = sec.sigma
  const dC = diameterInSection(sec, sC)
  const flat = Math.abs(sigma) < FLAT
  const rhoC = flat ? Infinity : dC / (2 * sigma)
  const sign = rhoC < 0 ? -1 : 1
  const x0 = travelAt(profile, sTop, tilt)
  const cosT = Math.cos(tilt - sec.beta)

  const surface = (X: number, Y: number): { phi: number; s: number } => {
    const xd = X - width / 2
    const yd = Y - height / 2
    if (flat) return { phi: (2 * xd) / dC, s: sC + yd }
    const q = rhoC - yd
    const rho = sign * Math.hypot(xd, q)
    const alpha = Math.atan2(sign * xd, sign * q)
    return { phi: alpha / sigma, s: sC + (2 * rhoC * yd - xd * xd - yd * yd) / (rhoC + rho) }
  }

  return {
    kind: 'sticker',
    width,
    height,
    breaksY: [],
    bandOf: () => 0,
    eval(X: number, Y: number): MapEval {
      const xd = X - width / 2
      const yd = Y - height / 2
      if (flat) {
        const s = sC + yd
        return { u: (xd * dRef) / dC, v: travelInSection(sec, s, tilt) - x0, ux: dRef / dC, uy: 0, vx: 0, vy: cosT }
      }
      const q = rhoC - yd
      const hyp2 = xd * xd + q * q
      const rho = sign * Math.sqrt(hyp2)
      const alpha = Math.atan2(sign * xd, sign * q)
      const s = sC + (2 * rhoC * yd - xd * xd - yd * yd) / (rhoC + rho)
      const f = dRef / (2 * sigma * hyp2)
      return {
        u: (alpha / sigma) * (dRef / 2),
        v: travelInSection(sec, s, tilt) - x0,
        ux: f * q,
        uy: f * xd,
        vx: (cosT * -xd) / rho,
        vy: (cosT * q) / rho
      }
    },
    inverse(u: number, v: number) {
      const s = sAtTravel(profile, v + x0, tilt)
      const d = diameterInSection(sec, s)
      const phi = (2 * u) / dRef
      const alpha = phi * sigma
      const sinc = Math.abs(alpha) < 1e-8 ? 1 : Math.sin(alpha) / alpha
      const half = alpha / 2
      const sincHalf = Math.abs(half) < 1e-8 ? 1 : Math.sin(half) / half
      const xd = ((d * phi) / 2) * sinc
      const yd = s - sC + ((d * phi * phi * sigma) / 4) * sincHalf * sincHalf
      return { X: xd + width / 2, Y: yd + height / 2 }
    },
    surface
  }
}

/**
 * Whether a sticker-mapped rectangle stays inside one section of the profile.
 * The corners sit closer to the wide end than the edge centres, so the whole
 * outline is checked.
 */
export function stickerFits(profile: ProfileModel, sTop: number, width: number, height: number): boolean {
  const sC = sTop + height / 2
  if (sC < 0 || sC > profile.length) return false
  const sec: Section = sectionAt(profile, sC)
  const probe = createStickerMap({ profile, dRef: 1, tilt: 0, sTop }, width, height)
  const tol = 1e-6
  const limit = Math.PI * Math.abs(sec.sigma)
  const N = 16
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const pts = [
      probe.surface(t * width, 0),
      probe.surface(t * width, height),
      probe.surface(0, t * height),
      probe.surface(width, t * height)
    ]
    for (const p of pts) {
      if (p.s < sec.s0 - tol || p.s > sec.s1 + tol) return false
      if (Math.abs(sec.sigma) >= FLAT && Math.abs(p.phi * sec.sigma) >= limit) return false
    }
  }
  return true
}
