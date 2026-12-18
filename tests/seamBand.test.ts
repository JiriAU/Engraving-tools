import { describe, expect, it } from 'vitest'
import { type Subpath, emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { dRefFromRulerReading } from '../src/renderer/src/core/geometry'
import { canDraw, digitText, textWidth } from '../src/renderer/src/core/svg/digits'
import { seamTestBand } from '../src/renderer/src/core/svg/template'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

function box(subs: Subpath[]) {
  return extendBox(emptyBox(), subs)
}

describe('digit stroke font', () => {
  it('draws every digit and sign, sized to the cap height', () => {
    expect(canDraw('-0123456789+.')).toBe(true)
    expect(canDraw('A')).toBe(false)
    const b = box(digitText('8', 0, 0, 3))
    expect(b.minY).toBeCloseTo(0, 9)
    expect(b.maxY).toBeCloseTo(3, 9)
    expect(b.maxX - b.minX).toBeCloseTo(textWidth('8', 3), 9)
  })

  it('centres and right-aligns on the anchor', () => {
    const w = textWidth('80', 2.5)
    const c = box(digitText('80', 10, 0, 2.5, 'center'))
    expect((c.minX + c.maxX) / 2).toBeCloseTo(10, 9)
    const r = box(digitText('80', 10, 0, 2.5, 'right'))
    expect(r.maxX).toBeCloseTo(10, 9)
    expect(r.maxX - r.minX).toBeCloseTo(w, 9)
  })

  it('refuses characters it cannot draw', () => {
    expect(() => digitText('1A', 0, 0, 3)).toThrow()
  })
})

describe('seam test band', () => {
  const dRef = 80
  const band = seamTestBand({ dRef, secondLineAt: 60, rulerReach: 15, checkScale: [80 / 85, 80 / 75] })

  it('runs one turn plus the ruler reach', () => {
    expect(band.length).toBeCloseTo(Math.PI * dRef + 15, 9)
    expect(band.lineV).toHaveLength(2)
    expect(band.lineV[1] - band.lineV[0]).toBeCloseTo(60, 9)
  })

  it('reads 0 when the settings are right and recovers the real diameter otherwise', () => {
    expect(dRefFromRulerReading(band.length, band.rulerReach, 0)).toBeCloseTo(dRef, 9)
    // Real effective diameter 81: one turn uses pi*81 of the file, so the pointer lands at length - pi*81.
    const landsAt = band.length - Math.PI * 81
    const reading = landsAt - band.rulerReach
    expect(reading).toBeLessThan(0)
    expect(dRefFromRulerReading(band.length, band.rulerReach, reading)).toBeCloseTo(81, 9)
  })

  it('keeps everything inside its bounds', () => {
    const subs = band.group.children.flatMap((c) => (c as FlatPath).subpaths)
    const b = box(subs)
    expect(b.minX).toBeGreaterThanOrEqual(band.bounds.uMin)
    expect(b.maxX).toBeLessThanOrEqual(band.bounds.uMax)
    expect(b.minY).toBeGreaterThanOrEqual(band.bounds.vMin)
    expect(b.maxY).toBeLessThanOrEqual(band.bounds.vMax)
  })

  it('pre-scales the stretch square by dRef / d at each line', () => {
    const checks = (band.group.children[1] as FlatPath).subpaths
    // rectPath gives one closed subpath per square; the first square belongs to line 1.
    const sq = box([checks[0]])
    expect(sq.maxY - sq.minY).toBeCloseTo(10, 9)
    expect(sq.maxX - sq.minX).toBeCloseTo((10 * 80) / 85, 9)
  })

  it('makes one line when asked', () => {
    const one = seamTestBand({ dRef, secondLineAt: null, checkScale: [1] })
    expect(one.lineV).toHaveLength(1)
    expect(one.rulerReach).toBe(10)
  })
})
