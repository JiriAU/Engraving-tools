import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/renderer/src/core/bezier/cubic'
import { type NestPart, nest, partsOfArtwork } from '../src/renderer/src/core/nest/nest'
import { type Region, grow, overlap, regionArea, regionBounds, regionToSubpaths } from '../src/renderer/src/core/shape/region'
import { cutStyle, engraveStyle } from '../src/renderer/src/core/svg/laser'
import type { Matrix } from '../src/renderer/src/core/svg/transform'
import type { FlatGroup } from '../src/renderer/src/core/svg/types'

const rect = (x: number, y: number, w: number, h: number): Pt[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]
const hole = (x: number, y: number, w: number, h: number): Pt[] => rect(x, y, w, h).reverse()

function part(name: string, outline: Region, count = 1): NestPart {
  return { name, outline, count, art: { type: 'group', children: [{ type: 'path', subpaths: regionToSubpaths(outline), style: cutStyle() }] } }
}

const at = (m: Matrix, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] })
const L: Region = [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 100 }, { x: 0, y: 100 }]]

describe('sheet nesting', () => {
  it('interlocks two L shapes where their boxes would need two sheets', () => {
    const made = nest([part('L', L, 2)], { width: 150, height: 106, margin: 0, gap: 2, turns: 'quarter', cell: 0, inHoles: true })
    expect(made.sheets).toHaveLength(1)
    // the parts keep the gap, and stay on the sheet
    const placed = made.sheets[0].spots.map((s) => L.map((ring) => ring.map((p) => at(s.matrix, p))))
    expect(regionArea(overlap(grow(placed[0], 0.99), grow(placed[1], 0.99)))).toBe(0)
    for (const p of placed) {
      const b = regionBounds(p)!
      expect(b.x).toBeGreaterThanOrEqual(-1e-6)
      expect(b.y).toBeGreaterThanOrEqual(-1e-6)
      expect(b.x + b.width).toBeLessThanOrEqual(150 + 1e-6)
      expect(b.y + b.height).toBeLessThanOrEqual(106 + 1e-6)
    }
    // the second is turned half way round
    expect(made.sheets[0].spots.map((s) => s.turn).sort()).toEqual([0, 180])
  })

  it('needs two sheets for the L shapes when they may not turn', () => {
    const made = nest([part('L', L, 2)], { width: 150, height: 106, margin: 0, gap: 2, turns: 'none', cell: 0, inHoles: true })
    expect(made.sheets).toHaveLength(2)
  })

  it('puts a small part in the hole of a frame, unless told not to', () => {
    const frame: Region = [rect(0, 0, 100, 100), hole(10, 10, 80, 80)]
    const square: Region = [rect(0, 0, 50, 50)]
    const parts = [part('frame', frame), part('square', square)]
    const o = { width: 104, height: 104, margin: 1, gap: 2, turns: 'quarter' as const, cell: 0, inHoles: true }
    expect(nest(parts, o).sheets).toHaveLength(1)
    expect(nest(parts, { ...o, inHoles: false }).sheets).toHaveLength(2)
  })

  it('places every copy, and says how much of the sheets is used', () => {
    const made = nest([part('tile', [rect(0, 0, 30, 30)], 10)], { width: 100, height: 100, margin: 2, gap: 2, turns: 'quarter', cell: 0, inHoles: true })
    expect(made.sheets.map((s) => s.spots.length)).toEqual([9, 1])
    expect(made.sheets[0].parts).toEqual([{ name: 'tile', count: 9 }])
    expect(made.used).toBeCloseTo(9000 / 20000, 6)
  })

  it('names the part that fits on no sheet', () => {
    expect(() => nest([part('panel', [rect(0, 0, 300, 50)])], { width: 200, height: 200, margin: 5, gap: 2, turns: 'eighth', cell: 0, inHoles: true })).toThrow(/“panel”, 300 × 50 mm, does not fit/)
  })

  it('moves the engraving with its part', () => {
    const p = part('tag', [rect(0, 0, 60, 20)], 2)
    p.art.children.push({ type: 'path', subpaths: regionToSubpaths([rect(5, 5, 2, 2)]), style: engraveStyle() })
    const made = nest([p], { width: 70, height: 70, margin: 0, gap: 2, turns: 'quarter', cell: 0, inHoles: true })
    const sheet = made.sheets[0]
    sheet.spots.forEach((spot, k) => {
      const group = sheet.group.children[k] as FlatGroup
      const dot = group.children[1]
      if (dot.type !== 'path') throw new Error('no dot')
      const expected = at(spot.matrix, { x: 5, y: 5 })
      expect(dot.subpaths[0].start.x).toBeCloseTo(expected.x, 6)
      expect(dot.subpaths[0].start.y).toBeCloseTo(expected.y, 6)
    })
  })
})

describe('parts from a drawing', () => {
  const art: FlatGroup = {
    type: 'group',
    children: [
      { type: 'path', subpaths: regionToSubpaths([rect(10, 10, 50, 30), rect(30, 20, 10, 10)]), style: cutStyle() },
      { type: 'path', subpaths: regionToSubpaths([rect(15, 15, 5, 5)]), style: engraveStyle() },
      { type: 'path', subpaths: regionToSubpaths([rect(100, 10, 20, 20)]), style: cutStyle() }
    ]
  }

  it('reads the material from the cut lines, a cut-out hole as a hole', () => {
    const [whole] = partsOfArtwork('sign', art, false)
    expect(regionArea(whole.outline)).toBeCloseTo(1500 - 100 + 400, 0)
    expect(regionBounds(whole.outline)!.x).toBeCloseTo(0, 6)
  })

  it('splits the drawing into its separate pieces, each with what is drawn on it', () => {
    const parts = partsOfArtwork('sign', art, true)
    expect(parts).toHaveLength(2)
    const big = parts.find((p) => regionArea(p.outline) > 1000)!
    expect(big.art.children).toHaveLength(2)
    expect(parts.map((p) => p.name).sort()).toEqual(['sign 1', 'sign 2'])
  })

  it('takes a drawing without cut lines as solid', () => {
    const plain: FlatGroup = { type: 'group', children: [{ type: 'path', subpaths: regionToSubpaths([rect(0, 0, 40, 40), hole(10, 10, 20, 20)]), style: engraveStyle() }] }
    const [p] = partsOfArtwork('badge', plain, false)
    expect(regionArea(p.outline)).toBeCloseTo(1600, 0)
  })
})
