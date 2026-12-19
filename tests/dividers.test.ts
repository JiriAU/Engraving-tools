import { describe, expect, it } from 'vitest'
import { type DividerOptions, assembleDividers, compartments, dividerCount, dividerPieces, makeDividers, wallSlotsFile } from '../src/renderer/src/core/dividers/dividers'
import { regionArea, regionBounds } from '../src/renderer/src/core/shape/region'

const BASE: DividerOptions = {
  room: { length: 200, width: 120, height: 60 },
  material: { thickness: 3, kerf: 0.15 },
  fit: 0,
  lower: 3,
  along: { equal: 4 },
  across: { equal: 2 },
  ends: 'loose',
  play: 0.5,
  wall: 3
}

describe('compartments', () => {
  it('shares the room out equally, dividers between', () => {
    const c = compartments(200, 3, { equal: 4 }, 'along')
    expect(c).toHaveLength(4)
    expect(c[0]).toBeCloseTo((200 - 9) / 4)
  })

  it('gives the last compartment what is left', () => {
    expect(compartments(100, 3, { widths: [40, 20] }, 'along')).toEqual([40, 20, 34])
  })

  it('says when the widths do not fit', () => {
    expect(() => compartments(100, 3, { widths: [60, 40] }, 'along the length')).toThrow(/more than the 100 mm/)
  })
})

describe('dividers', () => {
  it('makes long and cross dividers that slot together', () => {
    const d = makeDividers(BASE)
    expect(d.xs).toHaveLength(3)
    expect(d.ys).toHaveLength(1)
    expect(d.height).toBeCloseTo(57)
    expect(d.parts.map((p) => `${p.count} ${p.name}`)).toEqual(['1 Long divider', '3 Cross divider'])
    const long = d.parts[0]
    // loose: shorter than the room by the play at each end
    expect(regionBounds(long.face)!.width).toBeCloseTo(199)
    // three slots, each the thickness wide and a little over half the height deep
    const solid = 199 * 57 - 3 * 3 * (57 / 2 + 0.3)
    expect(regionArea(long.face)).toBeCloseTo(solid, 3)
    expect(dividerCount(d)).toBe(4)
  })

  it('puts the slots of the two kinds where they meet', () => {
    const d = makeDividers(BASE)
    const long = d.parts[0].face[0]
    const cross = d.parts[1].face[0]
    // the long divider's slots are open at the top, the cross divider's at the bottom
    const topNotch = long.filter((p) => Math.abs(p.y - (57 - 57 / 2 - 0.3)) < 1e-9).map((p) => p.x)
    expect(topNotch.length).toBe(6)
    const firstSlot = Math.min(...topNotch) + 0.5
    expect(firstSlot + 1.5).toBeCloseTo(d.xs[0])
    const bottomNotch = cross.filter((p) => Math.abs(p.y - (57 / 2 + 0.3)) < 1e-9).map((p) => p.x)
    expect(bottomNotch.length).toBe(2)
    expect(Math.min(...bottomNotch) + 0.5 + 1.5).toBeCloseTo(d.ys[0])
  })

  it('makes only one kind when the room is divided one way', () => {
    const d = makeDividers({ ...BASE, across: { equal: 1 } })
    expect(d.parts.map((p) => p.name)).toEqual(['Cross divider'])
    // without long dividers a cross divider has no slots: a plain rectangle
    expect(d.parts[0].face[0]).toHaveLength(4)
  })

  it('adds tabs through the walls, and the slots for them', () => {
    const d = makeDividers({ ...BASE, ends: 'slots' })
    expect(regionBounds(d.parts[0].face)!.width).toBeCloseTo(206)
    expect(d.walls!.map((w) => `${w.count} ${w.name} ${w.slots.length}`)).toEqual(['2 Front and back 3', '2 Sides 1'])
    const slot = d.walls![0].slots[0]
    expect(slot.width).toBeCloseTo(3 - 0.15)
    expect(slot.x + slot.width / 2).toBeCloseTo(d.xs[0])
    const file = wallSlotsFile(d.walls!)
    expect(file.group.children.map((c) => (c as { id?: string }).id)).toEqual(['guide', 'cut'])
    expect(file.page.height).toBeGreaterThan(4 * 60)
  })

  it('grows the parts for the kerf, and places them for 3D', () => {
    const d = makeDividers(BASE)
    const pieces = dividerPieces(d, 2, 0.2, 0)
    expect(pieces).toHaveLength(8)
    expect(pieces[0].width).toBeCloseTo(199.2, 1)
    const placed = assembleDividers(d, 10)
    expect(placed).toHaveLength(4)
    expect(placed[1].origin[2]).toBe(10)
    expect(placed[0].origin[1]).toBeCloseTo(d.ys[0] - 1.5)
  })

  it('says what is wrong in words', () => {
    expect(() => makeDividers({ ...BASE, along: { equal: 1 }, across: { equal: 1 } })).toThrow(/more than one compartment/)
    expect(() => makeDividers({ ...BASE, lower: 50 })).toThrow(/too low/)
    expect(() => makeDividers({ ...BASE, material: { thickness: 3, kerf: 3 } })).toThrow(/kerf/)
    expect(makeDividers({ ...BASE, along: { equal: 10 } }).warnings.join(' ')).toMatch(/narrowest compartment/)
  })
})
