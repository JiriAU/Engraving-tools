import { describe, expect, it } from 'vitest'
import { lineSeg } from '../src/renderer/src/core/bezier/cubic'
import { artOver, clipLine, splitSign, type SplitOptions } from '../src/renderer/src/core/split/split'
import { overlap, regionArea, unite } from '../src/renderer/src/core/shape/region'
import { engraveStyle, cutStyle } from '../src/renderer/src/core/svg/laser'
import type { FlatGroup } from '../src/renderer/src/core/svg/types'

const square = (x: number, y: number, w: number, h: number) => {
  const pts = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ]
  return { start: pts[0], segs: [lineSeg(pts[0], pts[1]), lineSeg(pts[1], pts[2]), lineSeg(pts[2], pts[3]), lineSeg(pts[3], pts[0])], closed: true }
}

const ART: FlatGroup = {
  type: 'group',
  children: [
    { type: 'path', subpaths: [square(100, 100, 800, 300)], style: engraveStyle() },
    { type: 'path', subpaths: [square(0, 0, 1000, 500)], style: cutStyle() }
  ]
}

const BASE: SplitOptions = {
  art: ART,
  width: 1000,
  height: 500,
  board: 'rectangle',
  margin: 0,
  corner: 0,
  join: 'jigsaw',
  columns: 0,
  rows: 0,
  bed: { width: 498, height: 319 },
  bedMargin: 5,
  kerf: 0.15,
  fit: 0,
  backing: false,
  marks: true
}

describe('big sign splitter', () => {
  it('splits a board larger than the bed into the fewest pieces that fit it', () => {
    const s = splitSign(BASE)
    expect(s.columns * s.rows).toBe(s.pieces.length)
    expect(s.pieces.length).toBeGreaterThanOrEqual(4)
    for (const p of s.pieces) expect(p.bounds.width <= 488 || p.turned).toBe(true)
    expect(s.warnings).toEqual([])
  })

  it('makes pieces that cover the board once, knobs and all', () => {
    const s = splitSign(BASE)
    const total = s.pieces.reduce((a, p) => a + regionArea(p.region), 0)
    expect(total).toBeCloseTo(1000 * 500, -1)
    expect(regionArea(unite(...s.pieces.map((p) => p.region)))).toBeCloseTo(1000 * 500, -1)
    expect(regionArea(overlap(s.pieces[0].region, s.pieces[1].region))).toBeLessThan(0.01)
    // a jigsaw join is longer than a straight one: knobs are in it
    expect(s.joins.some((j) => !(j.every((p) => Math.abs(p.x - j[0].x) < 1e-6) || j.every((p) => Math.abs(p.y - j[0].y) < 1e-6)))).toBe(true)
  })

  it('keeps straight joins straight, and offsets a backing board', () => {
    const s = splitSign({ ...BASE, join: 'straight', backing: true, columns: 3, rows: 2 })
    expect(s.pieces).toHaveLength(6)
    expect(s.joins.every((j) => j.every((p) => Math.abs(p.x - j[0].x) < 1e-6) || j.every((p) => Math.abs(p.y - j[0].y) < 1e-6))).toBe(true)
    expect(s.backing).toHaveLength(12)
    expect(s.backing.reduce((a, p) => a + regionArea(p.region), 0)).toBeCloseTo(500000, -1)
  })

  it('takes the board from the design and clips the art to each piece', () => {
    const s = splitSign({ ...BASE, board: 'design', join: 'dovetail' })
    const first = artOver(ART, s.pieces[0].region, true)
    // the red outline becomes the pieces' own; the engraving is cut to the piece
    expect(first.group.children).toHaveLength(1)
    const all = s.pieces.map((p) => artOver(ART, p.region, true))
    expect(all.every((a) => a.images.length === 0)).toBe(true)
  })

  it('clips lines to a region', () => {
    const region = [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]]
    const runs = clipLine([{ x: -5, y: 5 }, { x: 15, y: 5 }], region)
    expect(runs).toHaveLength(1)
    expect(runs[0][0].x).toBeCloseTo(0, 0)
    expect(runs[0][runs[0].length - 1].x).toBeCloseTo(10, 0)
  })

  it('says when a board cannot be taken from the design', () => {
    expect(() => splitSign({ ...BASE, art: { type: 'group', children: [ART.children[0]] }, board: 'design' })).toThrow(/no closed red cut line/)
    expect(splitSign({ ...BASE, join: 'straight' }).warnings.join(' ')).toMatch(/backing/)
  })
})
