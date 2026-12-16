import { sAtTravel, travelAt, travelInSection } from '../machine'
import { type BandPiece, bandPieces, diameterInSection, invDiameterIntegral } from '../profile'
import type { MapContext, MapEval, WarpMap } from './types'

/**
 * Full-wrap mappings where the artwork width always spans exactly one turn,
 * so the two ends meet at the seam at every height.
 *
 *   phi = 2 pi (X - W/2) / W
 *
 * Angular:   s = sTop + Y. Nothing is corrected; elements get wider where the
 *            tumbler is wider.
 * Conformal: ds/dY = pi D(s) / W. The vertical scale follows the horizontal
 *            scale, so shapes keep their proportions and only their size
 *            changes with the diameter.
 *
 * seamAdjust (mm) lengthens or shortens the rotation so the ends can be made
 * to meet on a machine that turns slightly more or less than a full turn.
 */

interface Piece extends BandPiece {
  yA: number
  yB: number
}

export interface WrapMapOptions {
  /** artwork width */
  width: number
  /** surface distance from the rim to the bottom edge of the band */
  sBottom: number
  seamAdjust?: number
}

function build(kind: 'angular' | 'conformal', ctx: MapContext, opts: WrapMapOptions): WarpMap {
  const { profile, dRef, tilt, sTop } = ctx
  const { width, sBottom } = opts
  const uScale = (Math.PI * dRef + (opts.seamAdjust ?? 0)) / width
  const x0 = travelAt(profile, sTop, tilt)
  const conformal = kind === 'conformal'
  const yScale = width / Math.PI

  const pieces: Piece[] = []
  let y = 0
  for (const p of bandPieces(profile, sTop, sBottom)) {
    const dy = conformal ? yScale * invDiameterIntegral(p.section.k, p.dA, p.sB - p.sA) : p.sB - p.sA
    pieces.push({ ...p, yA: y, yB: y + dy })
    y += dy
  }
  const height = y

  const bandOf = (Y: number): number => {
    for (let i = 0; i < pieces.length - 1; i++) {
      if (Y < pieces[i].yB) return i
    }
    return pieces.length - 1
  }

  const sOfY = (p: Piece, Y: number): number => {
    if (!conformal) return p.sA + (Y - p.yA)
    const k = p.section.k
    const t = (Y - p.yA) / yScale
    if (Math.abs(k) < 1e-9) return p.sA + p.dA * t
    return p.sA - (p.dA / k) * Math.expm1(-k * t)
  }

  const yOfS = (p: Piece, s: number): number => {
    if (!conformal) return p.yA + (s - p.sA)
    return p.yA + yScale * invDiameterIntegral(p.section.k, p.dA, s - p.sA)
  }

  const pieceOfS = (s: number): Piece => {
    for (let i = 0; i < pieces.length - 1; i++) {
      if (s < pieces[i].sB) return pieces[i]
    }
    return pieces[pieces.length - 1]
  }

  return {
    kind,
    width,
    height,
    breaksY: pieces.slice(0, -1).map((p) => p.yB),
    bandOf,
    eval(X: number, Y: number, band: number = bandOf(Y)): MapEval {
      const p = pieces[band]
      const s = sOfY(p, Y)
      const d = diameterInSection(p.section, s)
      const cosT = Math.cos(tilt - p.section.beta)
      return {
        u: (X - width / 2) * uScale,
        v: travelInSection(p.section, s, tilt) - x0,
        ux: uScale,
        uy: 0,
        vx: 0,
        vy: conformal ? (cosT * d) / yScale : cosT
      }
    },
    inverse(u: number, v: number) {
      const s = sAtTravel(profile, v + x0, tilt)
      return { X: width / 2 + u / uScale, Y: yOfS(pieceOfS(s), s) }
    },
    surface(X: number, Y: number) {
      return { phi: (2 * Math.PI * (X - width / 2)) / width, s: sOfY(pieces[bandOf(Y)], Y) }
    }
  }
}

export function createAngularMap(ctx: MapContext, opts: WrapMapOptions): WarpMap {
  return build('angular', ctx, opts)
}

export function createConformalMap(ctx: MapContext, opts: WrapMapOptions): WarpMap {
  return build('conformal', ctx, opts)
}
