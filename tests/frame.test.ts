import { describe, expect, it } from 'vitest'
import { type FrameOptions, assembleFrame, framePieces, frontFile, makeFrame } from '../src/renderer/src/core/frame/frame'
import { regionArea, regionBounds } from '../src/renderer/src/core/shape/region'

const BASE: FrameOptions = {
  photo: { width: 102, height: 152 },
  shape: 'rectangle',
  border: 25,
  corner: 8,
  overlap: 4,
  play: 1,
  material: { thickness: 3, kerf: 0.15 },
  glass: 2,
  photoStack: 0.5,
  hang: 'keyhole',
  lines: 'none',
  text: null
}

describe('picture frame', () => {
  it('makes a window smaller than the photo and a rebate larger', () => {
    const f = makeFrame(BASE)
    expect(f.window).toEqual({ width: 94, height: 144 })
    expect(f.rebate).toEqual({ width: 104, height: 154 })
    expect(f.outside).toEqual({ width: 144, height: 194 })
    expect(regionArea(f.front.face)).toBeCloseTo(144 * 194 - 94 * 144)
    expect(regionArea(f.parts[0].face)).toBeCloseTo(144 * 194 - 104 * 154)
  })

  it('makes the rebate deep enough for the glass, the photo and the back', () => {
    const f = makeFrame(BASE)
    // 2 + 0.5 + 3 = 5.5 mm: two layers of 3 mm
    expect(f.parts.map((p) => `${p.count} ${p.name}`)).toEqual(['2 Rebate layer', '1 Back', '4 Turn button'])
    expect(f.layers).toBe(3)
    expect(makeFrame({ ...BASE, glass: 0 }).parts[0].count).toBe(2)
    expect(makeFrame({ ...BASE, glass: 0, photoStack: 0 }).parts[0].count).toBe(1)
  })

  it('makes the back drop into the rebate, with a keyhole to hang it', () => {
    const f = makeFrame(BASE)
    const back = f.parts[1].face
    const b = regionBounds(back)!
    expect(b.width).toBeCloseTo(104 - 0.6)
    expect(regionArea(back)).toBeLessThan(103.4 * 153.4)
    expect(regionArea(makeFrame({ ...BASE, hang: 'none' }).parts[1].face)).toBeCloseTo(103.4 * 153.4)
  })

  it('makes oval and rounded frames', () => {
    const oval = makeFrame({ ...BASE, shape: 'oval' })
    expect(regionArea(oval.front.face)).toBeCloseTo((Math.PI / 4) * (144 * 194 - 94 * 144), -1)
    const round = makeFrame({ ...BASE, shape: 'rounded', corner: 10 })
    expect(regionArea(round.front.face)).toBeLessThan(144 * 194 - 94 * 144)
  })

  it('scores lines round the window and puts the front in its own file', () => {
    const f = makeFrame({ ...BASE, lines: 'two' })
    expect(f.lines).toHaveLength(2)
    const file = frontFile(f, 0.15)
    expect(file.group.children.map((c) => (c as { id?: string }).id)).toEqual(['score', 'cut'])
    expect(file.page.width).toBeCloseTo(144 + 0.15 + 4, 1)
    expect(framePieces(f, 2, 0.15)).toHaveLength(2 * (2 + 1 + 4))
    expect(assembleFrame(f)).toHaveLength(4)
  })

  it('says what is wrong in words', () => {
    expect(() => makeFrame({ ...BASE, border: 8 })).toThrow(/too narrow/)
    expect(() => makeFrame({ ...BASE, overlap: 60 })).toThrow(/no window/)
    expect(makeFrame({ ...BASE, play: 0 }).warnings.join(' ')).toMatch(/glass may not go/)
  })
})
