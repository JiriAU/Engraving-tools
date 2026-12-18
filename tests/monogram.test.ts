import { describe, expect, it } from 'vitest'
import { type Subpath, emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { type Monogram, PAGE_MARGIN, circleMonogram, interlockMonogram, lettersOf, monogramFile, monogramFrame, splitMonogram } from '../src/renderer/src/core/monogram/monogram'
import { overlap, piecesOf, regionArea, regionBounds, regionOf } from '../src/renderer/src/core/shape/region'
import { ENGRAVE_COLOR, usesColor } from '../src/renderer/src/core/svg/laser'
import type { FlatGroup } from '../src/renderer/src/core/svg/types'
import { openFont } from '../src/renderer/src/core/text/font'
import { TEST_FONT } from './fixtures/testFont'

// A font made for the tests by scripts/make-test-font.py: every letter is a block, 0.7 em tall and 0.5 em wide.
const font = openFont(TEST_FONT)

const boxOf = (subpaths: Subpath[]): { x: number; y: number; width: number; height: number } => {
  const b = extendBox(emptyBox(), subpaths)
  return { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY }
}
const area = (m: Monogram | { subpaths: Subpath[] }): number => regionArea(regionOf(m.subpaths))

describe('the letters of a monogram', () => {
  it('are what was typed, without the spaces', () => {
    expect(lettersOf(' A H\tV ')).toEqual(['A', 'H', 'V'])
    expect(lettersOf('')).toEqual([])
  })
})

describe('a circle monogram', () => {
  const CIRCLE = { diameter: 60, gap: 2, centre: 1.3 }

  it('stretches every letter until its top and bottom lie on the circle', () => {
    const made = circleMonogram(font, 'AHV', CIRCLE)
    expect(made.radius).toBe(30)
    expect(made.bounds).toEqual({ x: -30, y: -30, width: 60, height: 60 })
    const pieces = piecesOf(regionOf(made.subpaths))
    expect(pieces).toHaveLength(3)
    const [a, h, v] = pieces.map((p) => regionBounds(p)!).sort((p, q) => p.x - q.x)
    // the outer letters start 0.95 of the radius from the middle, and are as wide as each other
    expect(a.x).toBeCloseTo(-28.5, 2)
    expect(v.x + v.width).toBeCloseTo(28.5, 2)
    expect(a.width).toBeCloseTo(v.width, 2)
    // the middle one is 1.3 times as wide, and 2 mm lie between neighbours
    expect(h.width / a.width).toBeCloseTo(1.3, 2)
    expect(h.x - (a.x + a.width)).toBeCloseTo(2, 2)
    // the middle letter spans the middle of the circle, so it is as high as the circle; the outer ones are lower
    expect(h.height).toBeCloseTo(60, 1)
    expect(a.height).toBeLessThan(59)
    expect(a.height).toBeCloseTo(v.height, 2)
    // every corner of every letter lies on the circle: the letters fill it but for the gaps and the ends
    const round = Math.PI * 30 * 30
    expect(area(made)).toBeGreaterThan(0.85 * round)
    expect(area(made)).toBeLessThan(0.95 * round)
    for (const sp of made.subpaths) for (const p of [sp.start, ...sp.segs.map((s) => s.p)]) expect(Math.hypot(p.x, p.y)).toBeLessThan(30.01)
    expect(made.warnings).toEqual([])
  })

  it('takes one to four letters', () => {
    const one = circleMonogram(font, 'O', CIRCLE)
    const b = boxOf(one.subpaths)
    // a letter on its own keeps away from the sides, where it would lose its height
    expect(b.x).toBeCloseTo(-0.72 * 30, 2)
    expect(b.width).toBeCloseTo(2 * 0.72 * 30, 2)
    const two = piecesOf(regionOf(circleMonogram(font, 'AV', CIRCLE).subpaths)).map((p) => regionBounds(p)!)
    expect(two).toHaveLength(2)
    expect(two[0].width).toBeCloseTo(two[1].width, 2)
    expect(piecesOf(regionOf(circleMonogram(font, 'AHVO', CIRCLE).subpaths))).toHaveLength(4)
  })

  it('says what is wrong with letters that make no monogram', () => {
    expect(() => circleMonogram(font, '  ', CIRCLE)).toThrow(/Type the letters/)
    expect(() => circleMonogram(font, 'AHVOA', CIRCLE)).toThrow(/up to 4 letters/)
    expect(() => circleMonogram(font, 'AZ', CIRCLE)).toThrow(/no shape for "Z"/)
    expect(() => circleMonogram(font, 'AH', { ...CIRCLE, diameter: 0 })).toThrow(/needs a size/)
    expect(() => circleMonogram(font, 'AHV', { ...CIRCLE, gap: 40 })).toThrow(/leaves none for the letters/)
  })
})

describe('interlocking letters', () => {
  // letters 28 high and 20 wide; the second covers half of the first and stands 7 lower
  const LOCK = { height: 28, overlap: 0.5, stagger: 0.25, centre: 1.3, crossing: 'joined' as const, gap: 1 }

  it('sets each letter over part of the one before, stepping down', () => {
    const made = interlockMonogram(font, 'AH', LOCK)
    expect(made.bounds.width).toBeCloseTo(30, 2)
    expect(made.bounds.height).toBeCloseTo(35, 2)
    expect(made.bounds.x).toBeCloseTo(-15, 2)
    expect(made.bounds.y).toBeCloseTo(-17.5, 2)
    expect(made.radius).toBeCloseTo(Math.hypot(30, 35) / 2, 2)
    // joined: one shape, the shared part counted once
    expect(piecesOf(regionOf(made.subpaths))).toHaveLength(1)
    expect(area(made)).toBeCloseTo(2 * 20 * 28 - 10 * 21, 0)
  })

  it('lays the later letter in front, with a clear line beside it', () => {
    const made = interlockMonogram(font, 'AH', { ...LOCK, crossing: 'stacked' })
    const pieces = piecesOf(regionOf(made.subpaths))
    expect(pieces).toHaveLength(2)
    // the letter in front is whole
    const whole = pieces.map((p) => regionArea(p)).filter((a) => Math.abs(a - 20 * 28) < 1)
    expect(whole).toHaveLength(1)
    // the one behind lost the shared part and a line 1 mm wide along the two edges it met
    expect(area(made)).toBeLessThan(2 * 20 * 28 - 10 * 21 - 25)
    expect(area(made)).toBeGreaterThan(2 * 20 * 28 - 10 * 21 - 40)
  })

  it('weaves: where two letters cross more than once they take turns to pass over', () => {
    // H is one block in this font, so a lower letter under a higher one crosses it once: woven then equals stacked
    const once = interlockMonogram(font, 'AH', { ...LOCK, crossing: 'woven' })
    expect(area(once)).toBeCloseTo(area(interlockMonogram(font, 'AH', { ...LOCK, crossing: 'stacked' })), 1)
    // "i" is a stem and a dot: laid over a block it crosses it in two places
    const lone = regionOf(interlockMonogram(font, 'i', LOCK).subpaths)
    const places = piecesOf(lone).length
    if (places > 1) {
      const woven = interlockMonogram(font, 'Ai', { ...LOCK, overlap: 0.9, stagger: 0, crossing: 'woven' })
      const stacked = interlockMonogram(font, 'Ai', { ...LOCK, overlap: 0.9, stagger: 0, crossing: 'stacked' })
      expect(area(woven)).not.toBeCloseTo(area(stacked), 0)
    }
    // without a clear line, woven letters are simply joined
    expect(area(interlockMonogram(font, 'AH', { ...LOCK, crossing: 'woven', gap: 0 }))).toBeCloseTo(area(interlockMonogram(font, 'AH', LOCK)), 1)
  })

  it('makes the middle letter of three larger, and warns when letters do not cross', () => {
    const made = interlockMonogram(font, 'AHV', { ...LOCK, stagger: 0, overlap: 0.3 })
    // 28 high at the sides, 36.4 in the middle, all centred on one line
    expect(made.bounds.height).toBeCloseTo(36.4, 2)
    expect(made.warnings).toEqual([])
    const apart = interlockMonogram(font, 'AH', { ...LOCK, overlap: 0 })
    expect(apart.warnings.join(' ')).toMatch(/do not cross anywhere/)
    expect(() => interlockMonogram(font, '', LOCK)).toThrow(/Type the letters/)
    expect(() => interlockMonogram(font, 'AHVOA', LOCK)).toThrow(/up to 4 letters/)
  })
})

describe('a split monogram', () => {
  // a letter 50 high (and 35.7 wide in this font); the name 5 high
  const SPLIT = { height: 50, nameHeight: 5, gap: 2, rules: true, rule: 1, shift: 0 }

  it('takes a band out of the letter and sets the name in it, between two lines', () => {
    const made = splitMonogram(font, font, 'H', 'AHA', SPLIT)
    const pieces = piecesOf(regionOf(made.subpaths))
      .map((p) => regionBounds(p)!)
      .sort((a, b) => a.y - b.y)
    // from the top: half the letter, a line, the three letters of the name, a line, the other half
    expect(pieces).toHaveLength(7)
    const [top, upper, , , , lower, bottom] = pieces
    expect(top.y).toBeCloseTo(-25, 2)
    expect(bottom.y + bottom.height).toBeCloseTo(25, 2)
    expect(top.height).toBeCloseTo(bottom.height, 2)
    // the name is 5 high with 2 clear above it, then a line of 1, then 1.2 clear to the letter
    expect(upper.height).toBeCloseTo(1, 2)
    expect(upper.y + upper.height).toBeCloseTo(-4.5, 2)
    expect(top.y + top.height).toBeCloseTo(-4.5 - 1 - 1.2, 2)
    expect(lower.y).toBeCloseTo(4.5, 2)
    // the lines are longer than letter and name
    expect(upper.width).toBeGreaterThan(top.width)
    expect(made.bounds.width).toBeCloseTo(upper.width, 2)
    expect(made.warnings).toEqual([])
  })

  it('can leave the lines out and move the name up or down', () => {
    const plain = splitMonogram(font, font, 'H', 'AHA', { ...SPLIT, rules: false })
    const pieces = piecesOf(regionOf(plain.subpaths))
      .map((p) => regionBounds(p)!)
      .sort((a, b) => a.y - b.y)
    expect(pieces).toHaveLength(5)
    // without lines the letter comes as near as the clear room
    expect(pieces[0].y + pieces[0].height).toBeCloseTo(-4.5, 2)
    const lower = splitMonogram(font, font, 'H', 'AHA', { ...SPLIT, rules: false, shift: 0.2 })
    const halves = piecesOf(regionOf(lower.subpaths))
      .map((p) => regionBounds(p)!)
      .sort((a, b) => a.y - b.y)
    expect(halves[0].height - halves[4].height).toBeCloseTo(20, 2)
  })

  it('says what is wrong, and warns when the name leaves little of the letter', () => {
    expect(() => splitMonogram(font, font, '', 'AHA', SPLIT)).toThrow(/Type the letter/)
    expect(() => splitMonogram(font, font, 'H', '  ', SPLIT)).toThrow(/Type the name/)
    expect(() => splitMonogram(font, font, 'Z', 'AHA', SPLIT)).toThrow(/no shape for "Z"/)
    expect(splitMonogram(font, font, 'H', 'AHA', { ...SPLIT, nameHeight: 24 }).warnings.join(' ')).toMatch(/more than half the height/)
    expect(splitMonogram(font, font, 'H', 'AZA', SPLIT).warnings.join(' ')).toMatch(/no shape for "Z"/)
  })
})

describe('a frame around a monogram', () => {
  it('draws a ring, a double ring and a ring of dots clear of the monogram', () => {
    const ring = monogramFrame(30, { kind: 'ring', gap: 2, weight: 1.5 })
    expect(ring.radius).toBe(33.5)
    expect(area(ring)).toBeCloseTo(Math.PI * (33.5 ** 2 - 32 ** 2), 0)
    const double = monogramFrame(30, { kind: 'double', gap: 2, weight: 1.5 })
    expect(double.radius).toBeCloseTo(32 + 1.5 + 1.2 + 0.5, 9)
    expect(piecesOf(regionOf(double.subpaths))).toHaveLength(2)
    const dots = monogramFrame(30, { kind: 'dots', gap: 2, weight: 1 })
    const each = piecesOf(regionOf(dots.subpaths))
    expect(each.length).toBeGreaterThan(40)
    expect(dots.radius).toBeCloseTo(33.6, 9)
    // nothing of any frame comes nearer to the middle than the monogram and the room around it
    for (const frame of [ring, double, dots]) expect(regionArea(overlap(regionOf(frame.subpaths), regionOf([{ start: { x: -31.9, y: 0 }, segs: circleSegs(31.9), closed: true }])))).toBeLessThan(0.5)
  })

  it('draws a wreath of two branches that leaves the top open', () => {
    const wreath = monogramFrame(30, { kind: 'wreath', gap: 2, weight: 1 })
    const region = regionOf(wreath.subpaths)
    expect(piecesOf(region)).toHaveLength(2)
    const b = regionBounds(region)!
    // the same on both sides
    expect(b.x).toBeCloseTo(-(b.x + b.width), 1)
    expect(Math.max(-b.x, b.y + b.height)).toBeLessThanOrEqual(wreath.radius + 0.01)
    // open at the top: nothing on the middle line above the middle
    expect(regionArea(overlap(region, [[{ x: -2, y: -60 }, { x: 2, y: -60 }, { x: 2, y: -20 }, { x: -2, y: -20 }]]))).toBe(0)
    // and clear of the monogram
    expect(regionArea(overlap(region, regionOf([{ start: { x: -31.5, y: 0 }, segs: circleSegs(31.5), closed: true }])))).toBeLessThan(0.5)
    expect(() => monogramFrame(30, { kind: 'ring', gap: 2, weight: 0 })).toThrow(/needs a thickness/)
  })
})

describe('the file of a monogram', () => {
  it('holds the monogram and its frame as one filled shape to engrave', () => {
    const made = circleMonogram(font, 'AHV', { diameter: 60, gap: 2, centre: 1.3 })
    const frame = monogramFrame(made.radius, { kind: 'ring', gap: 2, weight: 1.5 })
    const file = monogramFile(made, frame)
    const groups = file.group.children as FlatGroup[]
    expect(groups.map((g) => g.id)).toEqual(['engrave'])
    expect(usesColor(groups[0], ENGRAVE_COLOR)).toBe(true)
    expect(groups[0].children[0].type === 'path' && groups[0].children[0].subpaths.length).toBe(made.subpaths.length + frame.subpaths.length)
    expect(file.page).toEqual({ x: -33.5 - PAGE_MARGIN, y: -33.5 - PAGE_MARGIN, width: 67 + 2 * PAGE_MARGIN, height: 67 + 2 * PAGE_MARGIN })
    // without a frame the page fits the monogram
    const bare = monogramFile(interlockMonogram(font, 'AH', { height: 28, overlap: 0.5, stagger: 0.25, centre: 1.3, crossing: 'joined', gap: 1 }), null)
    expect(bare.page.width).toBeCloseTo(30 + 2 * PAGE_MARGIN, 2)
    expect(bare.page.height).toBeCloseTo(35 + 2 * PAGE_MARGIN, 2)
  })

  it('keeps a frame of your own as it was drawn, under the monogram', () => {
    const made = circleMonogram(font, 'AH', { diameter: 40, gap: 2, centre: 1.3 })
    const own: FlatGroup = { type: 'group', children: [] }
    const file = monogramFile(made, null, { group: own, radius: 35 })
    const groups = file.group.children as FlatGroup[]
    expect(groups.map((g) => g.id)).toEqual(['frame', 'engrave'])
    expect(groups[0].children[0]).toBe(own)
    expect(file.page.width).toBe(70 + 2 * PAGE_MARGIN)
  })
})

/** A circle about 0,0 as four curves, starting at its leftmost point. */
function circleSegs(r: number): Subpath['segs'] {
  const k = 0.5522847498 * r
  return [
    { c1: { x: -r, y: -k }, c2: { x: -k, y: -r }, p: { x: 0, y: -r } },
    { c1: { x: k, y: -r }, c2: { x: r, y: -k }, p: { x: r, y: 0 } },
    { c1: { x: r, y: k }, c2: { x: k, y: r }, p: { x: 0, y: r } },
    { c1: { x: -k, y: r }, c2: { x: -r, y: k }, p: { x: -r, y: 0 } }
  ]
}
