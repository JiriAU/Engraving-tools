import { describe, expect, it } from 'vitest'
import { type Pt, cubicsOf, evalCubic } from '../src/renderer/src/core/bezier/cubic'
import { fitRing, regionToCurves } from '../src/renderer/src/core/shape/fitCurves'
import { type Ring, circle, flattenSubpath, grow, regionOf } from '../src/renderer/src/core/shape/region'
import { toPathData } from '../src/renderer/src/core/svg/pathData'
import { rectPath } from '../src/renderer/src/core/svg/shapes'

/** Distance from a point to the nearest side of a ring. */
function distanceTo(ring: Ring, p: Pt): number {
  let best = Infinity
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const ex = b.x - a.x
    const ey = b.y - a.y
    const l2 = ex * ex + ey * ey
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - ex * t, p.y - a.y - ey * t))
  }
  return best
}

/** The furthest a fitted path strays from the ring it was fitted to, either way. */
function deviation(ring: Ring): { away: number; segs: number } {
  const sp = fitRing(ring)
  let away = 0
  for (const c of cubicsOf(sp)) for (let i = 0; i <= 20; i++) away = Math.max(away, distanceTo(ring, evalCubic(c, i / 20)))
  const curve = flattenSubpath(sp, 0.002)
  for (const p of ring) away = Math.max(away, distanceTo(curve, p))
  return { away, segs: sp.segs.length }
}

describe('curve fitting', () => {
  it('turns a many-sided circle into a few curves that stay on it', () => {
    const ring = circle(0, 0, 10)
    expect(ring.length).toBeGreaterThan(40)
    const { away, segs } = deviation(ring)
    expect(segs).toBeLessThanOrEqual(10)
    expect(away).toBeLessThan(0.03)
    // and on the true circle, not just on its many-sided stand-in
    for (const c of cubicsOf(fitRing(ring))) {
      for (let i = 0; i <= 10; i++) {
        const p = evalCubic(c, i / 10)
        expect(Math.abs(Math.hypot(p.x, p.y) - 10)).toBeLessThan(0.045)
      }
    }
  })

  it('keeps a square as four straight sides', () => {
    const [ring] = regionOf(rectPath(0, 0, 20, 10))
    const sp = fitRing(ring)
    expect(toPathData([sp])).toMatch(/^M[-\d. ]+(L[-\d. ]+){3}Z$/)
    expect(deviation(ring).away).toBeLessThan(1e-9)
  })

  it('keeps the straight sides of a rounded shape straight and its corners round', () => {
    const [ring] = grow(regionOf(rectPath(0, 0, 30, 20)), 3)
    const { away, segs } = deviation(ring)
    expect(away).toBeLessThan(0.03)
    expect(segs).toBeLessThan(ring.length / 2)
    expect(segs).toBeLessThanOrEqual(24)
  })

  it('keeps sharp inside corners sharp', () => {
    // an L shape: grown and shrunk back, its inside corner stays a corner
    const l = regionOf([...rectPath(0, 0, 30, 10), ...rectPath(0, 0, 10, 30)])
    const [ring] = grow(l, 2)
    const sp = fitRing(ring)
    const corner = { x: 12, y: 12 }
    const hit = [sp.start, ...sp.segs.map((s) => s.p)].some((p) => Math.hypot(p.x - corner.x, p.y - corner.y) < 0.01)
    expect(hit).toBe(true)
    expect(deviation(ring).away).toBeLessThan(0.03)
  })

  it('fits every ring of a region, holes included', () => {
    const frame = regionOf([...rectPath(0, 0, 30, 30), ...rectPath(10, 10, 10, 10)], 'evenodd')
    const paths = regionToCurves(grow(frame, 2))
    expect(paths).toHaveLength(2)
    expect(paths.every((p) => p.closed)).toBe(true)
  })
})
