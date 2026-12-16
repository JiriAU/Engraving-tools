import { describe, expect, it } from 'vitest'
import { clipSubpaths, signedArea } from '../src/renderer/src/core/bezier/clipRect'
import {
  type CubicPts,
  type Subpath,
  cubicCrossings,
  cubicsOf,
  emptyBox,
  evalCubic,
  extendBox,
  lineSeg,
  splitCubic
} from '../src/renderer/src/core/bezier/cubic'
import { warpCubic, warpSubpath } from '../src/renderer/src/core/bezier/warpFit'
import {
  type MapContext,
  type WarpMap,
  buildProfile,
  coneProfile,
  createConformalMap,
  createLevelMap,
  createStickerMap
} from '../src/renderer/src/core/geometry'
import { ellipsePath, rectPath } from '../src/renderer/src/core/svg/shapes'
import { envelopeFrame } from '../src/renderer/src/core/svg/template'

const cone = coneProfile(90, 70, 200)
const beta = Math.atan(10 / 200)
const stepped = buildProfile([
  { z: 0, d: 90 },
  { z: 120, d: 90 },
  { z: 200, d: 70 }
])

function sample(cubics: CubicPts[], perCubic: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = []
  for (const c of cubics) {
    for (let i = 0; i <= perCubic; i++) pts.push(evalCubic(c, i / perCubic))
  }
  return pts
}

/** Distance from a point to a polyline (to its segments, not just its vertices). */
function distToPolyline(px: number, py: number, poly: { x: number; y: number }[]): number {
  let best = Infinity
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]
    const b = poly[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0
    best = Math.min(best, Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy)))
  }
  return best
}

/** Largest distance from the true warped curve to the fitted one. */
function fitError(map: WarpMap, source: CubicPts, fitted: CubicPts[]): number {
  const dense = sample(fitted, 200)
  let worst = 0
  for (let i = 0; i <= 300; i++) {
    const p = evalCubic(source, i / 300)
    const t = map.eval(p.x, p.y)
    worst = Math.max(worst, distToPolyline(t.u, t.v, dense))
  }
  return worst
}

describe('cubic helpers', () => {
  it('finds where a cubic crosses a value', () => {
    // straight line from 0 to 9
    expect(cubicCrossings(0, 3, 6, 9, 4.5)).toHaveLength(1)
    expect(cubicCrossings(0, 3, 6, 9, 4.5)[0]).toBeCloseTo(0.5, 12)
    // S-curve crossing three times
    const ts = cubicCrossings(-1, 10, -10, 1, 0)
    expect(ts.length).toBe(3)
    expect(ts[1]).toBeCloseTo(0.5, 9)
    for (const t of ts) {
      const m = 1 - t
      const v = -m * m * m + 3 * m * m * t * 10 + 3 * m * t * t * -10 + t * t * t
      expect(v).toBeCloseTo(0, 9)
    }
    // the same curve crosses 0.3 only twice
    expect(cubicCrossings(0, 10, -10, 0, 0.3)).toHaveLength(2)
    // no crossing
    expect(cubicCrossings(1, 2, 3, 4, 10)).toEqual([])
    // touching the end points does not count
    expect(cubicCrossings(0, 1, 2, 3, 0)).toEqual([])
    expect(cubicCrossings(0, 1, 2, 3, 3)).toEqual([])
  })

  it('splits a cubic without changing its shape', () => {
    const c: CubicPts = [
      { x: 0, y: 0 },
      { x: 10, y: 30 },
      { x: 40, y: -20 },
      { x: 50, y: 10 }
    ]
    const [a, b] = splitCubic(c, 0.3)
    const pa = evalCubic(a, 0.5)
    const pb = evalCubic(b, 0.5)
    const ea = evalCubic(c, 0.15)
    const eb = evalCubic(c, 0.65)
    expect(pa.x).toBeCloseTo(ea.x, 12)
    expect(pa.y).toBeCloseTo(ea.y, 12)
    expect(pb.x).toBeCloseTo(eb.x, 12)
    expect(pb.y).toBeCloseTo(eb.y, 12)
  })

  it('computes tight bounds and exact areas', () => {
    const circle = ellipsePath(5, 7, 10, 10)
    const box = extendBox(emptyBox(), circle)
    expect(box.minX).toBeCloseTo(-5, 6)
    expect(box.maxX).toBeCloseTo(15, 6)
    expect(box.minY).toBeCloseTo(-3, 6)
    expect(box.maxY).toBeCloseTo(17, 6)
    // the four-arc circle is within 0.03 % of a true circle's area
    expect(Math.abs(signedArea(circle))).toBeCloseTo(Math.PI * 100, 0)
    expect(Math.abs(signedArea(rectPath(0, 0, 30, 20)))).toBeCloseTo(600, 9)
  })
})

describe('warp fitting', () => {
  const maps: { name: string; map: WarpMap }[] = [
    { name: 'level', map: createLevelMap({ profile: cone, dRef: 90, tilt: beta, sTop: 20 }, 160, 150) },
    { name: 'sticker', map: createStickerMap({ profile: cone, dRef: 80, tilt: beta, sTop: 40 }, 120, 100) },
    {
      name: 'conformal',
      map: createConformalMap({ profile: cone, dRef: 80, tilt: beta, sTop: 10 }, { width: 270, sBottom: 190 })
    },
    { name: 'level on stepped', map: createLevelMap({ profile: stepped, dRef: 85, tilt: 0.02, sTop: 60 }, 200, 120) }
  ]

  for (const { name, map } of maps) {
    it(`${name}: fitted curves stay within tolerance`, () => {
      const W = map.width
      const H = map.height
      const shapes: CubicPts[] = [
        // a long diagonal line
        ((): CubicPts => {
          const a = { x: 2, y: 3 }
          const b = { x: W - 2, y: H - 3 }
          const s = lineSeg(a, b)
          return [a, s.c1, s.c2, s.p]
        })(),
        // a vertical line near the edge, where the warp is strongest
        ((): CubicPts => {
          const a = { x: W - 1, y: 1 }
          const b = { x: W - 1, y: H - 1 }
          const s = lineSeg(a, b)
          return [a, s.c1, s.c2, s.p]
        })(),
        // a wavy curve
        [
          { x: 5, y: H * 0.2 },
          { x: W * 0.4, y: H * 1.1 },
          { x: W * 0.6, y: -H * 0.1 },
          { x: W - 5, y: H * 0.8 }
        ],
        // a curve with a retracted handle, as Illustrator writes corner points
        [
          { x: 10, y: 10 },
          { x: 10, y: 10 },
          { x: W * 0.5, y: H * 0.9 },
          { x: W * 0.8, y: H * 0.5 }
        ]
      ]
      for (const c of shapes) {
        const fitted = warpCubic(map, c, { tolerance: 0.01, maxDepth: 12 })
        expect(fitted.length).toBeGreaterThan(0)
        expect(fitted.length).toBeLessThan(200)
        // 0.01 mm at the checked parameters; allow a little between them
        expect(fitError(map, c, fitted)).toBeLessThan(0.02)
        // pieces join end to end
        for (let i = 1; i < fitted.length; i++) {
          expect(fitted[i][0].x).toBeCloseTo(fitted[i - 1][3].x, 9)
          expect(fitted[i][0].y).toBeCloseTo(fitted[i - 1][3].y, 9)
        }
      }
    })
  }

  it('keeps closed paths closed and warps the closing edge', () => {
    const map = maps[0].map
    // triangle written without its last edge: Z supplies it
    const tri: Subpath = {
      start: { x: 20, y: 20 },
      segs: [lineSeg({ x: 20, y: 20 }, { x: 140, y: 30 }), lineSeg({ x: 140, y: 30 }, { x: 80, y: 130 })],
      closed: true
    }
    const out = warpSubpath(map, tri)
    const last = out.segs[out.segs.length - 1].p
    expect(last.x).toBe(out.start.x)
    expect(last.y).toBe(out.start.y)
    // the closing edge runs from (80,130) back to (20,20); its midpoint must be on the output
    const mid = map.eval(50, 75)
    expect(distToPolyline(mid.u, mid.v, sample(cubicsOf(out), 200))).toBeLessThan(0.02)
  })

  it('cuts curves exactly where the tumbler changes section', () => {
    const map = maps[3].map
    expect(map.breaksY.length).toBe(1)
    const yBreak = map.breaksY[0]
    const a = { x: 30, y: 5 }
    const b = { x: 170, y: 115 }
    const s = lineSeg(a, b)
    const fitted = warpCubic(map, [a, s.c1, s.c2, s.p])
    const vBreak = map.eval(0, yBreak).v
    const joins = fitted.slice(0, -1).map((c) => c[3].y)
    expect(joins.some((v) => Math.abs(v - vBreak) < 1e-9)).toBe(true)
  })

  it('leaves straight horizontal lines straight in the level mapping', () => {
    const map = maps[0].map
    const a = { x: 10, y: 60 }
    const b = { x: 150, y: 60 }
    const s = lineSeg(a, b)
    const fitted = warpCubic(map, [a, s.c1, s.c2, s.p])
    expect(fitted.length).toBe(1)
    for (const p of fitted[0]) expect(p.y).toBeCloseTo(fitted[0][0].y, 9)
  })
})

describe('envelope frame', () => {
  /** Largest sideways error of the frame's right side against the exact curve. */
  function sideError(map: WarpMap): number {
    const frame = envelopeFrame(map)
    if (!frame) throw new Error('no frame')
    const right = cubicsOf(frame)[1]
    let worst = 0
    for (let i = 0; i <= 200; i++) {
      const t = i / 200
      const got = evalCubic(right, t)
      const truth = map.eval(map.width, t * map.height)
      worst = Math.max(worst, Math.abs(got.x - truth.u))
      expect(got.y).toBeCloseTo(truth.v, 6)
    }
    return worst
  }

  it('has exactly four anchors and evenly spaced control points', () => {
    const map = createLevelMap({ profile: cone, dRef: 90, tilt: beta, sTop: 0 }, 100, cone.length)
    const frame = envelopeFrame(map)
    expect(frame).not.toBeNull()
    if (!frame) return
    expect(frame.segs).toHaveLength(4)
    expect(frame.closed).toBe(true)
    const [top, right] = cubicsOf(frame)
    // top edge: straight, thirds
    expect(top[1].x - top[0].x).toBeCloseTo((top[3].x - top[0].x) / 3, 9)
    expect(top[1].y).toBeCloseTo(top[0].y, 9)
    // right edge: control points at one and two thirds of the height
    expect(right[1].y).toBeCloseTo(cone.length / 3, 9)
    expect(right[2].y).toBeCloseTo((2 * cone.length) / 3, 9)
  })

  it('one cubic per side is accurate where a straight side is not', () => {
    const ctx: MapContext = { profile: cone, dRef: 90, tilt: beta, sTop: 0 }
    const logo = createLevelMap(ctx, 100, cone.length)
    const errLogo = sideError(logo)
    expect(errLogo).toBeGreaterThan(0.005)
    expect(errLogo).toBeLessThan(0.02)
    const wrap = createLevelMap(ctx, Math.PI * 90, cone.length)
    expect(sideError(wrap)).toBeLessThan(0.05)
    // a straight side (the trapezoid method) is off by far more
    let straight = 0
    const a = wrap.eval(wrap.width, 0)
    const b = wrap.eval(wrap.width, wrap.height)
    for (let i = 0; i <= 100; i++) {
      const t = i / 100
      straight = Math.max(straight, Math.abs(a.u + (b.u - a.u) * t - wrap.eval(wrap.width, t * wrap.height).u))
    }
    expect(straight).toBeGreaterThan(2)
  })

  it('is not offered across sections', () => {
    const map = createLevelMap({ profile: stepped, dRef: 85, tilt: 0, sTop: 60 }, 100, 120)
    expect(envelopeFrame(map)).toBeNull()
  })
})

describe('seam clipper', () => {
  const circle = ellipsePath(0, 0, 10, 10)
  const segmentArea = (x: number): number => x * Math.sqrt(100 - x * x) + 100 * Math.asin(x / 10)

  it('cuts a filled circle to a band', () => {
    const out = clipSubpaths(circle, 'x', -5, 5, 'fill')
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(true)
    const expected = segmentArea(5) - segmentArea(-5)
    expect(Math.abs(signedArea(out))).toBeCloseTo(expected, 1)
    const box = extendBox(emptyBox(), out)
    expect(box.minX).toBeGreaterThanOrEqual(-5 - 1e-9)
    expect(box.maxX).toBeLessThanOrEqual(5 + 1e-9)
  })

  it('keeps holes', () => {
    const ring = [...ellipsePath(0, 0, 10, 10), ...ellipsePath(0, 0, 5, 5)]
    const out = clipSubpaths(ring, 'x', -100, 2, 'fill')
    expect(out).toHaveLength(2)
    // outer and inner are both cut by x <= 2: with even-odd fill the area is their difference
    const outer = Math.abs(signedArea([out[0]]))
    const inner = Math.abs(signedArea([out[1]]))
    const seg5 = (x: number): number => x * Math.sqrt(25 - x * x) + 25 * Math.asin(x / 5)
    expect(outer).toBeCloseTo(segmentArea(2) - segmentArea(-10), 1)
    expect(inner).toBeCloseTo(seg5(2) - seg5(-5), 1)
  })

  it('is unchanged when applied twice', () => {
    const once = clipSubpaths(circle, 'x', -5, 5, 'fill')
    const twice = clipSubpaths(once, 'x', -5, 5, 'fill')
    expect(twice[0].segs.length).toBe(once[0].segs.length)
    expect(signedArea(twice)).toBeCloseTo(signedArea(once), 9)
  })

  it('returns shapes untouched when inside and drops them when outside', () => {
    expect(clipSubpaths(circle, 'x', -20, 20, 'fill')).toEqual(circle)
    expect(clipSubpaths(circle, 'x', 30, 40, 'fill')).toEqual([])
    expect(clipSubpaths(circle, 'y', -20, 20, 'stroke')).toEqual(circle)
  })

  it('cuts strokes open instead of running them along the seam', () => {
    // the circle starts at (10, 0); keep x >= 0: one open arc through the start point
    const out = clipSubpaths(circle, 'x', 0, 100, 'stroke')
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(false)
    expect(out[0].segs).toHaveLength(2)
    expect(out[0].start.x).toBeCloseTo(0, 9)
    expect(out[0].segs[1].p.x).toBeCloseTo(0, 9)
    // keep the middle band: two separate arcs
    const band = clipSubpaths(circle, 'x', -5, 5, 'stroke')
    expect(band).toHaveLength(2)
    expect(band.every((sp) => !sp.closed)).toBe(true)
  })

  it('cuts along the other axis too', () => {
    const out = clipSubpaths(rectPath(0, 0, 30, 20), 'y', 5, 12, 'fill')
    expect(Math.abs(signedArea(out))).toBeCloseTo(30 * 7, 9)
  })
})
