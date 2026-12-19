import { describe, expect, it } from 'vitest'
import { type BoxOptions, type MadeBox, assembleBox, boxPieces, makeBox, partCount } from '../src/renderer/src/core/box/box'
import type { Vec3 } from '../src/renderer/src/core/box/joints'
import { type Region, piecesOf, ringContains } from '../src/renderer/src/core/shape/region'

const BASE: BoxOptions = {
  kind: 'box',
  length: 160,
  width: 100,
  height: 70,
  measure: 'outside',
  material: { thickness: 3, kerf: 0.15 },
  fit: 0,
  finger: 12,
  lid: 'lift',
  play: 1,
  drawers: 3,
  pull: { width: 30, height: 12 },
  lantern: { pattern: 'honeycomb', size: 20, bar: 4, border: 10, top: 'open', light: 40 }
}

const inRegion = (region: Region, x: number, y: number): boolean => region.filter((ring) => ringContains(ring, { x, y })).length % 2 === 1
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How many parts hold a point of space, when every part is in its place. */
function holders(made: MadeBox, p: Vec3): number {
  let n = 0
  for (const part of assembleBox(made)) {
    const d: Vec3 = [p[0] - part.origin[0], p[1] - part.origin[1], p[2] - part.origin[2]]
    const depth = dot(d, part.w)
    if (depth < 0 || depth > made.thickness) continue
    if (inRegion(part.face, dot(d, part.u), dot(d, part.v))) n++
  }
  return n
}

/** No two parts take the same place: checked on a grid through the whole box. */
function noOverlap(made: MadeBox): void {
  const { length, width, height } = made.outside
  for (let x = 0.31; x < length; x += 1.3) {
    for (let y = 0.29; y < width; y += 1.3) {
      for (let z = 0.27; z < height; z += 1.3) {
        const n = holders(made, [x, y, z])
        if (n > 1) throw new Error(`${n} parts at ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`)
      }
    }
  }
}

describe('boxes', () => {
  it('makes an open box with a lift-off lid, sized from the inside', () => {
    const made = makeBox({ ...BASE, measure: 'inside' })
    expect(made.inside.length).toBeCloseTo(160)
    expect(made.inside.width).toBeCloseTo(100)
    expect(made.inside.height).toBeCloseTo(BASE.height)
    expect(made.parts.map((p) => `${p.places.length} ${p.name}`)).toEqual(['2 Front and back', '2 Side', '1 Bottom', '1 Lid', '1 Lid insert'])
    expect(partCount(made)).toBe(7)
    noOverlap(made)
  })

  it('makes a box with a sliding lid in glued rails, the front lowered under it', () => {
    const made = makeBox({ ...BASE, lid: 'slide' })
    const names = made.parts.map((p) => p.name)
    expect(names).toContain('Sliding lid')
    expect(names).toContain('Front (lowered)')
    expect(names.filter((n) => /rail|lip/.test(n))).toHaveLength(4)
    for (const part of made.parts) expect(piecesOf(part.face), part.name).toHaveLength(1)
    noOverlap(made)
    // the lid is held: there is a lip over its edge, and a rail under it
    const lid = made.parts.find((p) => p.name === 'Sliding lid')!.places[0]
    const z = lid.origin[2]
    expect(holders(made, [made.thickness + 1, 50, z - 1])).toBe(1)
    expect(holders(made, [made.thickness + 1, 50, z + made.thickness + 1])).toBe(1)
  })

  it('makes a carcass and drawers that fit in it with the play asked for', () => {
    const made = makeBox({ ...BASE, kind: 'drawers', height: 120, drawers: 3, play: 1 })
    expect(made.drawer).not.toBeNull()
    const d = made.drawer!
    expect(d.length).toBeCloseTo(made.inside.length - 2)
    expect(3 * d.height + 4).toBeCloseTo(made.inside.height)
    const fronts = made.parts.find((p) => p.name === 'Drawer front')!
    expect(fronts.places).toHaveLength(3)
    // a finger hole in each front
    expect(fronts.face.length).toBeGreaterThan(1)
    noOverlap(made)
  })

  it('makes a lantern with patterned walls in one piece and a tea light holder', () => {
    for (const pattern of ['honeycomb', 'cells', 'scales', 'dots'] as const) {
      const made = makeBox({ ...BASE, kind: 'lantern', height: 140, lantern: { ...BASE.lantern, pattern, top: 'vent' } })
      for (const part of made.parts) expect(piecesOf(part.face), `${pattern} ${part.name}`).toHaveLength(1)
      const wall = made.parts.find((p) => p.name === 'Front and back')!
      // the pattern takes material out of the wall
      expect(wall.face.length).toBeGreaterThan(5)
      expect(made.parts.some((p) => p.name === 'Tea light holder')).toBe(true)
    }
  })

  it('warns of a flame too near the top, and of thin bars', () => {
    const made = makeBox({ ...BASE, kind: 'lantern', height: 70, lantern: { ...BASE.lantern, bar: 2 } })
    expect(made.warnings.join(' ')).toMatch(/flame/)
    expect(made.warnings.join(' ')).toMatch(/break easily/)
  })

  it('says what is wrong in words', () => {
    expect(() => makeBox({ ...BASE, length: 0 })).toThrow('needs a length')
    expect(() => makeBox({ ...BASE, finger: 2 })).toThrow('at least as wide as the material')
    expect(() => makeBox({ ...BASE, kind: 'drawers', height: 60, drawers: 6 })).toThrow('too low')
    expect(() => makeBox({ ...BASE, kind: 'lantern', lantern: { ...BASE.lantern, bar: 25 } })).toThrow('no holes')
  })

  it('gives every part to cut once for each copy, grown by half the kerf', () => {
    const made = makeBox(BASE)
    const pieces = boxPieces(made, 2, 0.2, 0)
    expect(pieces).toHaveLength(2 * partCount(made))
    const lid = pieces.find((p) => p.name === 'Lid')!
    expect(lid.width).toBeCloseTo(made.outside.length + 0.2, 1)
  })
})

describe('box maker settings', () => {
  it('keeps a size for each kind when switching', async () => {
    const { BOX_DEFAULTS, switchKind } = await import('../src/renderer/src/tools/box-maker/store')
    const mine = { ...BOX_DEFAULTS, length: 200 }
    const drawers = { ...mine, ...switchKind(mine, 'drawers') }
    expect([drawers.kind, drawers.length, drawers.height]).toEqual(['drawers', 150, 130])
    const back = { ...drawers, ...switchKind(drawers, 'box') }
    expect([back.kind, back.length, back.height]).toEqual(['box', 200, 60])
    expect(switchKind(back, 'box')).toEqual({})
  })
})
