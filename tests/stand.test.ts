import { describe, expect, it } from 'vitest'
import { holesOf, overlap, regionArea, regionBounds, withoutHoles } from '../src/renderer/src/core/shape/region'
import { PART_GAP, STEADY_DEGREES, type StandOptions, makeStand, sideViewDrawing, standSheets } from '../src/renderer/src/core/stands/stand'
import { CUT_COLOR, usesColor } from '../src/renderer/src/core/svg/laser'

const BASE: StandOptions = {
  style: 'base',
  sign: { width: 150, height: 100, thickness: 3 },
  lean: 10,
  material: { thickness: 3, kerf: 0.2 },
  fit: 0,
  base: { margin: 15, depth: 50, radius: 5, tongue: false, tongueLength: 60, layers: 2 },
  feet: { depth: 60, height: 25, slotDepth: 12 },
  easel: { depth: 90, restHeight: 70, spacing: 80 },
  bought: { slotLength: 100, slotWidth: 3.2, slotDepth: 10, clearance: 0.5, radius: 8 }
}
const size = (r: Parameters<typeof regionBounds>[0]) => {
  const b = regionBounds(r)!
  return [+b.width.toFixed(3), +b.height.toFixed(3)]
}

describe('a flat base with a slot', () => {
  it('draws the slot narrower than the sign by the kerf, so that it comes out snug', () => {
    const made = makeStand(BASE)
    expect(made.slot).toBeCloseTo(2.8, 9)
    expect(made.parts).toHaveLength(1)
    const base = made.parts[0]
    expect(base).toMatchObject({ name: 'Base', count: 2, of: 'stand', width: 180, height: 50 })
    // the whole sign stands in the slot: as long as the sign is wide, less the kerf, with a little ease
    expect(size(holesOf(base.outline))).toEqual([150.1, 2.8])
    // in the middle of the base
    const slot = regionBounds(holesOf(base.outline))!
    expect(slot.x).toBeCloseTo(14.95, 6)
    expect(slot.y).toBeCloseTo(23.6, 6)
  })

  it('makes the fit looser or tighter', () => {
    expect(makeStand({ ...BASE, fit: 0.15 }).slot).toBeCloseTo(2.95, 9)
    expect(makeStand({ ...BASE, fit: -0.1 }).slot).toBeCloseTo(2.7, 9)
    expect(() => makeStand({ ...BASE, material: { thickness: 3, kerf: 0.2 }, sign: { ...BASE.sign, thickness: 0.2 } })).toThrow(/no slot/)
  })

  it('gives the sign a tongue as deep as the bases are thick', () => {
    const made = makeStand({ ...BASE, base: { ...BASE.base, tongue: true } })
    expect(made.parts.map((p) => p.name)).toEqual(['Base', 'Sign with its tongue'])
    // the base is as long as the tongue and its margins
    expect(made.parts[0].width).toBe(90)
    expect(size(holesOf(made.parts[0].outline))).toEqual([60.1, 2.8])
    const sign = made.parts[1]
    expect(sign).toMatchObject({ of: 'sign', count: 1, width: 150, height: 106 })
    // the body, and a tongue drawn wider by the kerf below it
    expect(regionArea(sign.outline)).toBeCloseTo(150 * 100 + 60.2 * 6, 1)
    expect(() => makeStand({ ...BASE, base: { ...BASE.base, tongue: true, tongueLength: 150 } })).toThrow(/shorter/)
  })

  it('tells how far it tilts before it falls, and warns when that is little', () => {
    const made = makeStand(BASE)
    // the weight is 50 above the table over the middle of a base 50 deep
    expect(made.tip!.forward).toBeCloseTo(26.57, 1)
    expect(made.tip!.back).toBeCloseTo(26.57, 1)
    expect(made.warnings).toEqual([])
    const tall = makeStand({ ...BASE, sign: { ...BASE.sign, height: 300 } })
    expect(tall.tip!.forward).toBeLessThan(STEADY_DEGREES)
    expect(tall.warnings.join(' ')).toMatch(/is enough to make it fall.*deeper/)
    expect(makeStand({ ...BASE, base: { ...BASE.base, layers: 1 } }).warnings.join(' ')).toMatch(/only 3 mm deep/)
  })

  it('refuses a base with no room beside the slot', () => {
    expect(() => makeStand({ ...BASE, base: { ...BASE.base, depth: 10 } })).toThrow(/at least 15 mm deep/)
    expect(() => makeStand({ ...BASE, base: { ...BASE.base, margin: 2 } })).toThrow(/beyond each end/)
    expect(() => makeStand({ ...BASE, sign: { ...BASE.sign, width: 0 } })).toThrow(/width/)
  })
})

describe('feet', () => {
  const FEET: StandOptions = { ...BASE, style: 'feet', lean: 0 }

  it('cuts two feet with an upright slot, the sign over their middle', () => {
    const made = makeStand(FEET)
    expect(made.parts).toHaveLength(1)
    expect(made.parts[0]).toMatchObject({ name: 'Foot', count: 2, width: 60, height: 25 })
    expect(made.slot).toBeCloseTo(2.8, 9)
    // a foot is one piece with the slot cut into its top
    expect(withoutHoles(made.parts[0].outline)).toHaveLength(1)
    expect(holesOf(made.parts[0].outline)).toHaveLength(0)
    expect(made.side!.balance.x).toBeCloseTo(30, 6)
    // the sign stands 13 above the table, in a slot 12 deep
    expect(made.side!.balance.y).toBeCloseTo(-(13 + 50), 6)
    expect(made.tip!.forward).toBeCloseTo(made.tip!.back, 6)
  })

  it('leans the slot back and moves it forward, so that the weight stays over the middle', () => {
    const made = makeStand({ ...FEET, lean: 10 })
    expect(made.side!.balance.x).toBeCloseTo(30, 6)
    // the sign's box in the side view: 100 long, leaning 10 degrees
    const sign = regionBounds(made.side!.sign)!
    expect(sign.height).toBeCloseTo(100 * Math.cos(Math.PI / 18) + 3 * Math.sin(Math.PI / 18), 2)
    expect(sign.width).toBeCloseTo(100 * Math.sin(Math.PI / 18) + 3 * Math.cos(Math.PI / 18), 2)
    // the slot leaves the foot whole under it and takes its own width out of the top
    expect(regionArea(made.parts[0].outline)).toBeLessThan(regionArea(makeStand({ ...FEET, feet: { ...FEET.feet, slotDepth: 6 } }).parts[0].outline))
    // the sign is in the slot: it overlaps the drawn foot only by the kerf, which the laser takes away
    expect(regionArea(overlap(made.side!.sign, made.side!.stand))).toBeCloseTo(0.2 * 12, 0)
  })

  it('keeps the slot inside the foot when the sign is tall, and says when it then falls back', () => {
    const made = makeStand({ ...FEET, lean: 20, sign: { ...FEET.sign, height: 400 } })
    // the slot cannot go further forward than the front of the foot allows
    expect(made.side!.balance.x).toBeGreaterThan(60)
    expect(made.warnings.join(' ')).toMatch(/falls over backward/)
    expect(makeStand({ ...FEET, lean: 20, sign: { ...FEET.sign, height: 400 }, feet: { depth: 220, height: 40, slotDepth: 20 } }).warnings).toEqual([])
  })

  it('refuses a slot too deep for the foot or a foot too short for the lean', () => {
    expect(() => makeStand({ ...FEET, feet: { ...FEET.feet, slotDepth: 22 } })).toThrow(/too deep for the foot/)
    expect(() => makeStand({ ...FEET, lean: 30, feet: { depth: 18, height: 25, slotDepth: 12 } })).toThrow(/too short/)
    expect(() => makeStand({ ...FEET, lean: 45 })).toThrow(/between 0 and 30/)
    expect(makeStand({ ...FEET, feet: { ...FEET.feet, slotDepth: 4 } }).warnings.join(' ')).toMatch(/shallow/)
  })
})

describe('an easel', () => {
  const EASEL: StandOptions = { ...BASE, style: 'easel', lean: 15 }

  it('cuts two sides and the bar that joins them', () => {
    const made = makeStand(EASEL)
    expect(made.parts.map((p) => `${p.count} ${p.name}`)).toEqual(['2 Side', '1 Bar'])
    const [side, bar] = made.parts
    expect(side.width).toBeCloseTo(90, 1)
    expect(side.height).toBeCloseTo(70, 1)
    // the bar reaches 10 beyond each side and is 18 high
    expect([bar.width, bar.height]).toEqual([100, 18])
    // the joints take the stand's own material: 3 less the kerf, half the height of the bar deep
    expect(made.slot).toBeCloseTo(2.8, 9)
    expect(regionArea(bar.outline)).toBeCloseTo(100 * 18 - 2 * 2.8 * 9, 3)
    expect(withoutHoles(side.outline)).toHaveLength(1)
  })

  it('stands the sign on the shelf, leaning against the back rest', () => {
    const made = makeStand(EASEL)
    const sign = regionBounds(made.side!.sign)!
    // its foot is on the shelf, 8 above the table
    expect(sign.y + sign.height).toBeCloseTo(-8, 3)
    expect(regionArea(overlap(made.side!.sign, made.side!.stand))).toBeLessThan(0.3)
    expect(made.tip!.forward).toBeGreaterThan(STEADY_DEGREES)
    expect(made.tip!.back).toBeGreaterThan(STEADY_DEGREES)
    expect(made.warnings).toEqual([])
  })

  it('reaches forward of an upright sign with a toe, so that it does not tip over the front', () => {
    // a tall sign that hardly leans carries its weight close to the front
    for (const [height, lean] of [
      [100, 5],
      [200, 8],
      [300, 5],
      [120, 30]
    ]) {
      const made = makeStand({ ...EASEL, lean, sign: { ...EASEL.sign, height }, easel: { ...EASEL.easel, depth: 200 } })
      expect(made.tip!.forward).toBeGreaterThanOrEqual(lean < 30 ? 20 : 25)
      expect(made.tip!.forward).toBeLessThan(lean < 30 ? 21.5 : 40)
      expect(made.parts[0].width).toBeCloseTo(200, 1)
      expect(regionArea(overlap(made.side!.sign, made.side!.stand))).toBeLessThan(0.3)
    }
    // the toe is part of the depth: a tall sign asks for a deeper easel
    expect(() => makeStand({ ...EASEL, lean: 5, sign: { ...EASEL.sign, height: 500 } })).toThrow(/at least \d+ mm deep for a sign/)
  })

  it('says what is wrong with numbers that make no easel', () => {
    expect(() => makeStand({ ...EASEL, lean: 2 })).toThrow(/between 5 and 35/)
    expect(() => makeStand({ ...EASEL, easel: { ...EASEL.easel, depth: 40 } })).toThrow(/at least \d+ mm deep/)
    expect(() => makeStand({ ...EASEL, easel: { ...EASEL.easel, restHeight: 20 } })).toThrow(/at least 28 mm high/)
    expect(makeStand({ ...EASEL, sign: { ...EASEL.sign, height: 300 }, easel: { ...EASEL.easel, depth: 200 } }).warnings.join(' ')).toMatch(/third of the way up/)
    expect(makeStand({ ...EASEL, easel: { ...EASEL.easel, spacing: 160 } }).warnings.join(' ')).toMatch(/wider apart/)
  })
})

describe('a tongue for a bought base', () => {
  const BOUGHT: StandOptions = { ...BASE, style: 'tongue' }

  it('gives the sign a tongue that fits the slot, with play at its ends', () => {
    const made = makeStand(BOUGHT)
    expect(made.parts).toHaveLength(1)
    expect(made.parts[0]).toMatchObject({ name: 'Sign with its tongue', of: 'sign', width: 150, height: 110 })
    expect(made.slot).toBeNull()
    expect(made.side).toBeNull()
    // the tongue: the slot less the play, drawn wider by the kerf, 10 deep; the top corners rounded to 8
    expect(regionArea(made.parts[0].outline)).toBeCloseTo(150 * 100 + 99.7 * 10 - (4 - Math.PI) * 64 * 0.5, 0)
    expect(made.warnings).toEqual([])
  })

  it('says when the sign will not go in, will be loose, or needs no tongue', () => {
    expect(makeStand({ ...BOUGHT, sign: { ...BOUGHT.sign, thickness: 4 } }).warnings.join(' ')).toMatch(/will not go in/)
    expect(makeStand({ ...BOUGHT, sign: { ...BOUGHT.sign, thickness: 2 } }).warnings.join(' ')).toMatch(/loosely/)
    const narrow = makeStand({ ...BOUGHT, sign: { ...BOUGHT.sign, width: 90 } })
    expect(narrow.warnings.join(' ')).toMatch(/needs no tongue/)
    expect(narrow.parts[0]).toMatchObject({ name: 'Sign', height: 110 })
    expect(() => makeStand({ ...BOUGHT, bought: { ...BOUGHT.bought, slotLength: 0 } })).toThrow(/length/)
  })
})

describe('what is saved and shown', () => {
  it('lays every copy of every part out side by side, the sign on a sheet of its own', () => {
    const sheets = standSheets(makeStand({ ...BASE, base: { ...BASE.base, tongue: true } }))
    expect(sheets.map((s) => s.of)).toEqual(['stand', 'sign'])
    // two bases 90 long with gaps
    expect(sheets[0].page).toMatchObject({ x: 0, y: 0, width: 2 * 90 + 3 * PART_GAP, height: 50 + 2 * PART_GAP })
    const cut = sheets[0].group.children[0]
    expect(cut.type === 'group' && cut.id === 'cut' && cut.children.length).toBe(2)
    expect(usesColor(sheets[0].group, CUT_COLOR)).toBe(true)
    expect(sheets[1].page).toMatchObject({ width: 150 + 2 * PART_GAP, height: 106 + 2 * PART_GAP })
    const easel = standSheets(makeStand({ ...BASE, style: 'easel', lean: 15 }))
    expect(easel).toHaveLength(1)
    const parts = easel[0].group.children[0]
    expect(parts.type === 'group' && parts.children.length).toBe(3)
    expect(standSheets(makeStand({ ...BASE, style: 'tongue' })).map((s) => s.of)).toEqual(['sign'])
  })

  it('draws the side view on the table, with the plumb line of the sign', () => {
    const made = makeStand({ ...BASE, style: 'feet', lean: 10 })
    const view = sideViewDrawing(made.side!)
    expect(view.group.children).toHaveLength(5)
    // everything stands on the table at y = 0 and the view reaches a little below it
    expect(view.bounds.y + view.bounds.height).toBeGreaterThan(0)
    expect(view.bounds.y).toBeLessThan(-100)
    expect(view.bounds.x).toBeLessThan(0)
    expect(view.bounds.x + view.bounds.width).toBeGreaterThan(60)
  })
})
