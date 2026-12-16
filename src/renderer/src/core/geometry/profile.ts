/**
 * Tumbler profile: a surface of revolution described by straight sections.
 *
 * Conventions used throughout the geometry code:
 *  - z  axial distance from the rim, mm
 *  - s  distance from the rim measured along the surface (slant), mm
 *  - d  diameter, mm
 *  - a section "narrows" when its diameter gets smaller going away from the rim
 */

export interface ProfilePoint {
  /** axial distance from the rim */
  z: number
  /** diameter at that distance */
  d: number
}

export interface Section {
  index: number
  z0: number
  z1: number
  d0: number
  d1: number
  s0: number
  s1: number
  /** -dD/ds. Positive when the section narrows away from the rim. D(s) = d0 - k (s - s0) */
  k: number
  /** sine of the half-angle (k / 2), signed like k */
  sigma: number
  /** half-angle in radians, signed like k */
  beta: number
  /** dz/ds */
  cosBeta: number
}

export interface ProfileModel {
  points: ProfilePoint[]
  sections: Section[]
  /** total length along the surface */
  length: number
  /** total axial height */
  height: number
  dMin: number
  dMax: number
}

const EPS = 1e-9

export function buildProfile(points: ProfilePoint[]): ProfileModel {
  if (points.length < 2) throw new Error('A tumbler profile needs at least two points.')
  const pts = points.map((p) => ({ z: p.z, d: p.d })).sort((a, b) => a.z - b.z)
  const sections: Section[] = []
  let s = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dz = b.z - a.z
    if (!(a.d > 0) || !(b.d > 0)) throw new Error('Diameters must be greater than zero.')
    if (!(dz > EPS)) throw new Error('Profile points must be at different distances from the rim.')
    const dr = (b.d - a.d) / 2
    const len = Math.hypot(dz, dr)
    const sigma = -dr / len
    sections.push({
      index: i,
      z0: a.z,
      z1: b.z,
      d0: a.d,
      d1: b.d,
      s0: s,
      s1: s + len,
      k: 2 * sigma,
      sigma,
      beta: Math.asin(sigma),
      cosBeta: dz / len
    })
    s += len
  }
  const ds = pts.map((p) => p.d)
  return {
    points: pts,
    sections,
    length: s,
    height: pts[pts.length - 1].z - pts[0].z,
    dMin: Math.min(...ds),
    dMax: Math.max(...ds)
  }
}

/** A single cone (or cylinder) from rim diameter, base diameter and height. */
export function coneProfile(
  dRim: number,
  dBase: number,
  height: number,
  heightKind: 'vertical' | 'slant' = 'vertical'
): ProfileModel {
  let z = height
  if (heightKind === 'slant') {
    const dr = (dBase - dRim) / 2
    if (!(height > Math.abs(dr))) {
      throw new Error('The slant height is too short for these diameters.')
    }
    z = Math.sqrt(height * height - dr * dr)
  }
  return buildProfile([
    { z: 0, d: dRim },
    { z, d: dBase }
  ])
}

/** Convert points measured along the surface into axial points. */
export function pointsFromSlant(points: { s: number; d: number }[]): ProfilePoint[] {
  const pts = [...points].sort((a, b) => a.s - b.s)
  const out: ProfilePoint[] = []
  let z = 0
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      const ds = pts[i].s - pts[i - 1].s
      const dr = (pts[i].d - pts[i - 1].d) / 2
      if (!(ds > Math.abs(dr) + EPS)) {
        throw new Error('A surface distance is too short for the change in diameter.')
      }
      z += Math.sqrt(ds * ds - dr * dr)
    }
    out.push({ z, d: pts[i].d })
  }
  return out
}

/** Section containing s. At an interior boundary the section further from the rim is returned. */
export function sectionIndexAt(profile: ProfileModel, s: number): number {
  const secs = profile.sections
  for (let i = 0; i < secs.length - 1; i++) {
    if (s < secs[i].s1) return i
  }
  return secs.length - 1
}

export function sectionAt(profile: ProfileModel, s: number): Section {
  return profile.sections[sectionIndexAt(profile, s)]
}

export function diameterInSection(sec: Section, s: number): number {
  return sec.d0 - sec.k * (s - sec.s0)
}

export function diameterAt(profile: ProfileModel, s: number): number {
  return diameterInSection(sectionAt(profile, s), s)
}

export function zInSection(sec: Section, s: number): number {
  return sec.z0 + (s - sec.s0) * sec.cosBeta
}

export function zAt(profile: ProfileModel, s: number): number {
  return zInSection(sectionAt(profile, s), s)
}

export function sAtZ(profile: ProfileModel, z: number): number {
  const secs = profile.sections
  let sec = secs[secs.length - 1]
  for (let i = 0; i < secs.length - 1; i++) {
    if (z < secs[i].z1) {
      sec = secs[i]
      break
    }
  }
  return sec.s0 + (z - sec.z0) / sec.cosBeta
}

/** Section boundaries strictly inside (sA, sB). */
export function sectionBreaks(profile: ProfileModel, sA: number, sB: number): number[] {
  const out: number[] = []
  const secs = profile.sections
  for (let i = 0; i < secs.length - 1; i++) {
    const b = secs[i].s1
    if (b > sA + EPS && b < sB - EPS) out.push(b)
  }
  return out
}

export interface BandPiece {
  section: Section
  sA: number
  sB: number
  /** diameter at sA */
  dA: number
  /** diameter at sB */
  dB: number
}

/** The part of each section that lies inside [sA, sB], in order. */
export function bandPieces(profile: ProfileModel, sA: number, sB: number): BandPiece[] {
  const cuts = [sA, ...sectionBreaks(profile, sA, sB), sB]
  const pieces: BandPiece[] = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]
    const b = cuts[i + 1]
    const section = sectionAt(profile, (a + b) / 2)
    pieces.push({ section, sA: a, sB: b, dA: diameterInSection(section, a), dB: diameterInSection(section, b) })
  }
  return pieces
}

/** Integral of ds / D(s) over one straight piece that starts at diameter dA. */
export function invDiameterIntegral(k: number, dA: number, length: number): number {
  if (Math.abs(k) < 1e-9) return length / dA
  return -Math.log1p((-k * length) / dA) / k
}

/** Integral of ds / D(s) from sA to sB. */
export function integrateInvDiameter(profile: ProfileModel, sA: number, sB: number): number {
  let total = 0
  for (const p of bandPieces(profile, sA, sB)) {
    total += invDiameterIntegral(p.section.k, p.dA, p.sB - p.sA)
  }
  return total
}

export function diameterRange(profile: ProfileModel, sA: number, sB: number): { min: number; max: number } {
  let min = Infinity
  let max = -Infinity
  for (const p of bandPieces(profile, sA, sB)) {
    min = Math.min(min, p.dA, p.dB)
    max = Math.max(max, p.dA, p.dB)
  }
  return { min, max }
}
