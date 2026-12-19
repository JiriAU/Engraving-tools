import { describe, expect, it } from 'vitest'
import { type HingeOptions, flexLength, hingeCuts, hingeFile, makeHinge, parseHinges, serializeHinges, testSpacings, testStripsFile, upsertHinge } from '../src/renderer/src/core/hinge/hinge'

const BASE: HingeOptions = {
  material: { thickness: 3, kerf: 0.15 },
  radius: 15,
  angle: 90,
  width: 100,
  before: 40,
  after: 40,
  spacing: 1.5,
  cut: 20,
  bridge: 3
}

describe('living hinge', () => {
  it('makes the bending part as long as the arc along the middle of the material', () => {
    expect(flexLength(15, 90, 3)).toBeCloseTo((16.5 * Math.PI) / 2)
    const h = makeHinge(BASE)
    expect(h.flex).toBeCloseTo(25.918, 2)
    expect(h.length).toBeCloseTo(80 + h.flex)
    // rows cover the bending part, centred on it
    const xs = [...new Set(h.cuts.map((c) => +c.x1.toFixed(6)))].sort((a, b) => a - b)
    expect(xs.length).toBe(h.rows)
    expect(xs[0]).toBeLessThanOrEqual(40 + 1e-9)
    expect(xs[xs.length - 1]).toBeGreaterThanOrEqual(40 + h.flex - 1e-9)
    expect((xs[0] + xs[xs.length - 1]) / 2).toBeCloseTo(40 + h.flex / 2)
    expect(h.perRow).toBeCloseTo(90 / (h.rows - 1))
  })

  it('staggers the rows: a cut in the middle of one, a bridge in the middle of the next', () => {
    const { cuts } = hingeCuts({ spacing: 2, cut: 20, bridge: 4 }, 0, 2, 100)
    const row = (x: number): { y1: number; y2: number }[] => cuts.filter((c) => c.x1 === x).sort((a, b) => a.y1 - b.y1)
    expect(row(0).some((c) => c.y1 < 50 && c.y2 > 50)).toBe(true)
    expect(row(2).some((c) => c.y1 < 50 && c.y2 > 50)).toBe(false)
    // cuts stay within the panel, and the bridges in a row are as asked
    for (const c of cuts) expect(c.y1 >= 0 && c.y2 <= 100).toBe(true)
    const r = row(2)
    for (let i = 1; i < r.length; i++) expect(r[i].y1 - r[i - 1].y2).toBeCloseTo(4)
  })

  it('draws the hinge to cut first and the outline last', () => {
    const f = hingeFile(makeHinge(BASE))
    expect(f.group.children.map((c) => (c as { id?: string }).id)).toEqual(['cut', 'cut-edge'])
    expect(f.page.width).toBeCloseTo(80 + flexLength(15, 90, 3))
  })

  it('makes test strips with closer and wider rows, told apart by holes', () => {
    const sp = testSpacings(1.5, 0.15)
    expect(sp).toEqual([0.9, 1.2, 1.5, 1.88, 2.25])
    const f = testStripsFile(BASE, sp)
    expect(f.page.height).toBeCloseTo(5 * 30 + 4 * 4)
  })

  it('warns of thin strips, tight bends and the cuts running off the panel', () => {
    expect(makeHinge({ ...BASE, spacing: 0.8 }).warnings.join(' ')).toMatch(/burns through/)
    expect(makeHinge({ ...BASE, spacing: 5 }).warnings.join(' ')).toMatch(/tight bend/)
    expect(makeHinge({ ...BASE, before: 0, after: 0 }).warnings.join(' ')).toMatch(/run past the end/)
    expect(() => makeHinge({ ...BASE, cut: 120 })).toThrow(/longer than the panel is wide/)
  })

  it('keeps hinges that bent well, one for each material and pattern', () => {
    const a = upsertHinge([], { material: 'Birch ', thickness: 3, spacing: 1.5, cut: 20, bridge: 3, radius: 15, note: '', saved: '2026-12-19' }, 'a')
    const b = upsertHinge(a, { material: 'birch', thickness: 3, spacing: 1.5, cut: 20, bridge: 3, radius: 10, note: 'steamed', saved: '2026-12-20' }, 'b')
    expect(b).toHaveLength(1)
    expect(b[0].radius).toBe(10)
    expect(parseHinges(serializeHinges(b))).toEqual(b)
    expect(parseHinges('nonsense')).toEqual([])
  })
})
