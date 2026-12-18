/**
 * Machine model: how the laser's two axes land on the tumbler.
 *
 *  - Rotation: a canvas distance u (mm) turns the tumbler by phi = 2u / dRef.
 *  - Travel: the laser moves along a straight line above the tumbler. With the
 *    tumbler axis tilted by tau (positive lifts the end away from the rim), the
 *    top surface point at axial z and radius r sits at
 *        x = z cos(tau) - r sin(tau)      (along the laser travel)
 *        h = z sin(tau) + r cos(tau)      (height, i.e. focus)
 */

import {
  type ProfileModel,
  type Section,
  bandPieces,
  diameterInSection,
  sectionAt,
  zInSection
} from './profile'

export function travelInSection(sec: Section, s: number, tilt: number): number {
  const z = zInSection(sec, s)
  const r = diameterInSection(sec, s) / 2
  return z * Math.cos(tilt) - r * Math.sin(tilt)
}

export function travelAt(profile: ProfileModel, s: number, tilt: number): number {
  return travelInSection(sectionAt(profile, s), s, tilt)
}

export function heightInSection(sec: Section, s: number, tilt: number): number {
  const z = zInSection(sec, s)
  const r = diameterInSection(sec, s) / 2
  return z * Math.sin(tilt) + r * Math.cos(tilt)
}

export function heightAt(profile: ProfileModel, s: number, tilt: number): number {
  return heightInSection(sectionAt(profile, s), s, tilt)
}

/** Inverse of travelAt. Sections are extended beyond the ends of the profile. */
export function sAtTravel(profile: ProfileModel, x: number, tilt: number): number {
  const secs = profile.sections
  let sec = secs[secs.length - 1]
  for (let i = 0; i < secs.length - 1; i++) {
    if (x < travelInSection(secs[i], secs[i].s1, tilt)) {
      sec = secs[i]
      break
    }
  }
  const x0 = travelInSection(sec, sec.s0, tilt)
  return sec.s0 + (x - x0) / Math.cos(tilt - sec.beta)
}

export interface FocusInfo {
  /** lowest and highest surface height over the band, relative to the focus height */
  min: number
  max: number
  /** half the height range: the worst distance from best focus */
  deviation: number
  /** surface distance from the rim where the laser should be focused */
  focusS: number
}

function heightSamples(profile: ProfileModel, sA: number, sB: number, tilt: number): { s: number; h: number }[] {
  const out: { s: number; h: number }[] = []
  const pieces = bandPieces(profile, sA, sB)
  for (const p of pieces) {
    out.push({ s: p.sA, h: heightInSection(p.section, p.sA, tilt) })
  }
  const last = pieces[pieces.length - 1]
  out.push({ s: last.sB, h: heightInSection(last.section, last.sB, tilt) })
  return out
}

/** Focus variation over the band [sA, sB] for a given tilt. */
export function focusInfo(profile: ProfileModel, sA: number, sB: number, tilt: number): FocusInfo {
  const samples = heightSamples(profile, sA, sB, tilt)
  let min = Infinity
  let max = -Infinity
  for (const p of samples) {
    min = Math.min(min, p.h)
    max = Math.max(max, p.h)
  }
  const mid = (min + max) / 2
  // Where does the surface cross the mid height? Height is linear between samples.
  let focusS = (sA + sB) / 2
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i]
    const b = samples[i + 1]
    if ((a.h - mid) * (b.h - mid) <= 0 && a.h !== b.h) {
      focusS = a.s + ((mid - a.h) / (b.h - a.h)) * (b.s - a.s)
      break
    }
  }
  return { min: min - mid, max: max - mid, deviation: (max - min) / 2, focusS }
}

/** Tilt that keeps the band [sA, sB] closest to a single focus height. */
export function bestTilt(profile: ProfileModel, sA: number, sB: number): number {
  const pieces = bandPieces(profile, sA, sB)
  if (pieces.length === 1) return pieces[0].section.beta
  let lo = Infinity
  let hi = -Infinity
  for (const p of pieces) {
    lo = Math.min(lo, p.section.beta)
    hi = Math.max(hi, p.section.beta)
  }
  const range = (t: number): number => focusInfo(profile, sA, sB, t).deviation
  // Coarse scan, then golden-section refinement around the best sample.
  const N = 200
  let bestI = 0
  let bestV = Infinity
  for (let i = 0; i <= N; i++) {
    const v = range(lo + ((hi - lo) * i) / N)
    if (v < bestV) {
      bestV = v
      bestI = i
    }
  }
  let a = lo + ((hi - lo) * Math.max(0, bestI - 1)) / N
  let b = lo + ((hi - lo) * Math.min(N, bestI + 1)) / N
  const g = (Math.sqrt(5) - 1) / 2
  for (let i = 0; i < 60; i++) {
    const c = b - g * (b - a)
    const d = a + g * (b - a)
    if (range(c) < range(d)) b = d
    else a = c
  }
  return (a + b) / 2
}

/**
 * Reference diameter from a closure test on a roller rotary: a line of commanded
 * length lCmd is engraved around the tumbler at a place where the diameter is d.
 * gap is the distance left between the line's ends (negative if they overlap).
 */
export function dRefFromClosure(lCmd: number, d: number, gap: number): number {
  return lCmd / (Math.PI - gap / d)
}

/**
 * Reference diameter from the seam test band: a line `length` long in the
 * file, whose end pointer landed `reading` mm from the ruler's zero (positive
 * past zero, toward the line). Ruler and reading are in the file's own mm, so
 * the result does not depend on the tumbler's diameter at the line.
 */
export function dRefFromRulerReading(length: number, rulerReach: number, reading: number): number {
  return (length - rulerReach - reading) / Math.PI
}

/** Reference diameter from a measured arc: lCmd commanded, lMeasured engraved, at diameter d. */
export function dRefFromArc(lCmd: number, d: number, lMeasured: number): number {
  return (lCmd * d) / lMeasured
}
