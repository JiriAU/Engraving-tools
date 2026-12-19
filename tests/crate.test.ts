import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/renderer/src/core/bezier/cubic'
import { type CrateOptions, type PlacedPanel, assemble, makeCrate, stackHeight } from '../src/renderer/src/core/crate/crate'
import { cratePieces, crateFileNames, crateSheets, packPieces } from '../src/renderer/src/core/crate/sheets'
import { type Region, holesOf, regionBounds, ringContains, withoutHoles } from '../src/renderer/src/core/shape/region'
import { usesColor } from '../src/renderer/src/core/svg/laser'

const CRATE: CrateOptions = {
  length: 300,
  width: 200,
  height: 150,
  measure: 'inside',
  material: { thickness: 3, kerf: 0.15 },
  fit: 0,
  finger: 12,
  stacking: true,
  lid: false,
  handles: 'ends',
  handle: { width: 90, height: 30, fromTop: 18 },
  slats: 'none',
  slatCount: 4,
  slatGap: 10
}

function contains(region: Region, p: Pt): boolean {
  const hits = (rings: Region): number => rings.filter((ring) => ringContains(ring, p)).length
  return hits(withoutHoles(region)) - hits(holesOf(region)) > 0
}

type V = [number, number, number]
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How many panels fill a point of the stack. */
function cover(panels: PlacedPanel[], t: number, p: V): number {
  let n = 0
  for (const panel of panels) {
    const d: V = [p[0] - panel.origin[0], p[1] - panel.origin[1], p[2] - panel.origin[2]]
    const w = dot(d, panel.w)
    if (w <= 0 || w >= t) continue
    if (contains(panel.face, { x: dot(d, panel.u), y: dot(d, panel.v) })) n++
  }
  return n
}

/** Points along a strip of the crate, a few across its thickness at every step, kept off the exact edges. */
function strip(from: V, along: V, length: number, a: V, b: V, t: number): V[] {
  const out: V[] = []
  for (let s = 0.0731; s < length; s += 0.25) {
    for (const i of [0.21, 0.5, 0.79]) {
      for (const j of [0.23, 0.52, 0.81]) {
        out.push([0, 1, 2].map((k) => from[k] + along[k] * s + a[k] * i * t + b[k] * j * t) as V)
      }
    }
  }
  return out
}

describe('a stackable crate', () => {
  it('takes its outside from the inside and the thickness, and says what it holds', () => {
    const crate = makeCrate(CRATE)
    expect(crate.outside).toEqual({ length: 306, width: 206, height: 153 })
    expect(crate.inside).toEqual({ length: 300, width: 200, height: 150 })
    expect(crate.litres).toBeCloseTo(9, 9)
    const outside = makeCrate({ ...CRATE, measure: 'outside' })
    expect(outside.inside).toEqual({ length: 294, width: 194, height: 147 })
    expect(crate.panels.map((p) => `${p.count} ${p.name}`)).toEqual(['2 Side', '2 End', '1 Base'])
  })

  it('joins every edge with fingers that fill the strip once, leaving only the pockets empty', () => {
    for (const options of [CRATE, { ...CRATE, finger: 7.5, slats: 'all' as const, handles: 'all' as const, height: 200 }, { ...CRATE, stacking: false }]) {
      const crate = makeCrate(options)
      const { length: L, width: W, height: H } = crate.outside
      const t = crate.thickness
      const panels = assemble(crate, 1, false)
      // the four corners, from the table to the top
      for (const [x, y] of [
        [0, 0],
        [L - t, 0],
        [0, W - t],
        [L - t, W - t]
      ]) {
        for (const p of strip([x, y, 0], [0, 0, 1], H, [1, 0, 0], [0, 1, 0], t)) expect(cover(panels, t, p)).toBe(1)
      }
      const pockets = (centres: number[]) => (s: number) => centres.some((c) => Math.abs(s - c) < crate.tab!.pocket / 2)
      const inPocketX = crate.tab ? pockets(crate.tab.sides) : () => false
      const inPocketY = crate.tab ? pockets(crate.tab.ends) : () => false
      // along the bottom of the sides and the ends
      for (const y of [0, W - t]) {
        for (const p of strip([0, y, 0], [1, 0, 0], L, [0, 1, 0], [0, 0, 1], t)) expect(cover(panels, t, p)).toBe(inPocketX(p[0]) ? 0 : 1)
      }
      for (const x of [0, L - t]) {
        for (const p of strip([x, 0, 0], [0, 1, 0], W, [1, 0, 0], [0, 0, 1], t)) expect(cover(panels, t, p)).toBe(inPocketY(p[1]) ? 0 : 1)
      }
    }
  })

  it('makes fingers about as wide as asked, in odd numbers', () => {
    const crate = makeCrate(CRATE)
    expect(crate.fingers.least).toBeGreaterThan(9)
    expect(crate.fingers.most).toBeLessThan(15)
    expect(makeCrate({ ...CRATE, finger: 30 }).fingers.most).toBeGreaterThan(20)
  })

  it('puts tabs on the walls that drop into the pockets of the crate above and touch nothing there', () => {
    const crate = makeCrate(CRATE)
    const tab = crate.tab!
    expect(tab).toMatchObject({ width: 12, height: 2.5, pocket: 13 })
    // two on the long sides; two on the ends, beside the hand hole
    expect(tab.sides).toEqual([76.5, 229.5])
    expect(tab.ends).toEqual([51.5, 154.5])
    const { length: L, width: W, height: H } = crate.outside
    const t = crate.thickness
    const two = assemble(crate, 2, false)
    const lower = two.filter((p) => p.level === 0)
    const upper = two.filter((p) => p.level === 1)
    const tabPoints: V[] = []
    for (const c of tab.sides) for (const y of [0, W - t]) for (const s of [-5.9, -3, 0, 3, 5.9]) for (const z of [0.2, 0.9, 1.6]) tabPoints.push([c + s, y + t / 2, H + z])
    for (const c of tab.ends) for (const x of [0, L - t]) for (const s of [-5.9, -3, 0, 3, 5.9]) for (const z of [0.2, 0.9, 1.6]) tabPoints.push([x + t / 2, c + s, H + z])
    for (const p of tabPoints) {
      expect(cover(lower, t, p)).toBe(1)
      expect(cover(upper, t, p)).toBe(0)
    }
    // the walls of the crate above stand on the walls below, beside the tabs
    expect(cover(upper, t, [40, t / 2, H + 1])).toBe(1)
    expect(stackHeight(crate, 3, false)).toBeCloseTo(3 * 153 + 2.5, 9)
    expect(stackHeight(crate, 3, true)).toBeCloseTo(3 * 153 + 3, 9)
  })

  it('gives a short wall without a hand hole a single tab in the middle', () => {
    const crate = makeCrate({ ...CRATE, handles: 'none', width: 150 })
    expect(crate.tab!.ends).toEqual([78])
    expect(makeCrate({ ...CRATE, stacking: false }).tab).toBeNull()
  })

  it('cuts hand holes in the ends, or in every wall', () => {
    const holes = (o: CrateOptions) => makeCrate(o).panels.map((p) => `${p.name} ${holesOf(p.face).length}`)
    expect(holes(CRATE)).toEqual(['Side 0', 'End 1', 'Base 0'])
    expect(holes({ ...CRATE, handles: 'all' })).toEqual(['Side 1', 'End 1', 'Base 0'])
    expect(holes({ ...CRATE, handles: 'none' })).toEqual(['Side 0', 'End 0', 'Base 0'])
    const end = makeCrate(CRATE).panels[1]
    const hole = regionBounds(holesOf(end.face))!
    expect(hole.width).toBeCloseTo(90, 1)
    expect(hole.height).toBeCloseTo(30, 1)
    // 18 below the top edge, in the middle
    expect(hole.y + hole.height).toBeCloseTo(153 - 18, 1)
    expect(hole.x + hole.width / 2).toBeCloseTo(103, 1)
  })

  it('leaves boards with gaps on slatted walls, the top one high enough for a hand hole', () => {
    const crate = makeCrate({ ...CRATE, slats: 'all', slatCount: 4, slatGap: 10, handles: 'all' })
    const side = crate.panels[0]
    // three windows and the hand hole
    expect(holesOf(side.face)).toHaveLength(4)
    const windows = holesOf(side.face)
      .map((h) => regionBounds([h])!)
      .filter((b) => b.height < 11)
      .sort((a, b) => a.y - b.y)
    expect(windows).toHaveLength(3)
    // posts of 15 at either end; boards of (153 - 54 - 30) / 3 = 23 under a top one of 18 + 30 + 6
    expect(windows[0].x).toBeCloseTo(15, 1)
    expect(windows[0].width).toBeCloseTo(306 - 30, 1)
    expect(windows[0].y).toBeCloseTo(23, 1)
    expect(windows[2].y).toBeCloseTo(3 * 23 + 2 * 10, 1)
    expect(holesOf(makeCrate({ ...CRATE, slats: 'sides' }).panels[1].face)).toHaveLength(1)
  })

  it('makes a lid with notches for the tabs, or an insert below it when the crate does not stack', () => {
    const lid = makeCrate({ ...CRATE, lid: true }).panels.find((p) => p.kind === 'lid')!
    expect(lid).toMatchObject({ count: 1, perCrate: false, width: 306, height: 206 })
    // the hand hole in the middle; the notches are open to the edges, so they are not holes
    expect(holesOf(lid.face)).toHaveLength(1)
    const b = regionBounds(lid.face)!
    expect([b.width, b.height]).toEqual([306, 206])
    expect(contains(lid.face, { x: 76.5, y: 1.5 })).toBe(false)
    expect(contains(lid.face, { x: 76.5, y: 4.5 })).toBe(true)
    const plain = makeCrate({ ...CRATE, lid: true, stacking: false }).panels
    expect(plain.map((p) => p.name)).toEqual(['Side', 'End', 'Base', 'Lid', 'Lid insert'])
    expect(plain[4]).toMatchObject({ width: 299, height: 199 })
  })

  it('warns about a long thin base and small hand holes', () => {
    expect(makeCrate(CRATE).warnings).toEqual([])
    expect(makeCrate({ ...CRATE, length: 400 }).warnings).toEqual([])
    expect(makeCrate({ ...CRATE, length: 400, width: 320 }).warnings.join(' ')).toMatch(/326 mm across.*can bow/)
    expect(makeCrate({ ...CRATE, handle: { width: 60, height: 25, fromTop: 18 } }).warnings.join(' ')).toMatch(/tight for most hands/)
  })

  it('refuses what it cannot make, and says why', () => {
    expect(() => makeCrate({ ...CRATE, length: 0 })).toThrow(/needs a length/)
    expect(() => makeCrate({ ...CRATE, finger: 2 })).toThrow(/at least as wide as the material is thick/)
    expect(() => makeCrate({ ...CRATE, length: 10, width: 10 })).toThrow(/at least 24 mm long/)
    expect(() => makeCrate({ ...CRATE, handle: { width: 220, height: 30, fromTop: 18 } })).toThrow(/wider than the ends/)
    expect(() => makeCrate({ ...CRATE, height: 50 })).toThrow(/too low/)
    expect(() => makeCrate({ ...CRATE, slats: 'sides', slatCount: 8, slatGap: 15 })).toThrow(/fewer boards/)
    expect(() => makeCrate({ ...CRATE, width: 20, handles: 'none' })).toThrow(/ends are too short for stacking tabs/)
  })
})

describe('the parts on sheets', () => {
  const SHEET = { width: 498, height: 319, margin: 5, gap: 4 }

  it('draws every part grown by half the kerf and shrunk by a quarter of the fit', () => {
    const crate = makeCrate(CRATE)
    const pieces = cratePieces(crate, 1, 0.2, 0)
    expect(pieces.map((p) => p.name)).toEqual(['Side', 'Side', 'End', 'End', 'Base'])
    // the base: 306 x 206 and the kerf
    expect(pieces[4].width).toBeCloseTo(306.2, 2)
    expect(pieces[4].height).toBeCloseTo(206.2, 2)
    // the side and its tabs
    expect(pieces[0].height).toBeCloseTo(153 + 2.5 + 0.2, 2)
    const loose = cratePieces(crate, 1, 0.2, 0.2)
    expect(loose[4].width).toBeCloseTo(306.1, 2)
    // y downward: the tabs of a side are at its top
    const top = loose[0].outline.flat().filter((p) => p.y < 1)
    expect(top.length).toBeGreaterThan(0)
    expect(top.every((p) => Math.abs(p.x - 76.5 - 0.05) < 7 || Math.abs(p.x - 229.5 - 0.05) < 7)).toBe(true)
    expect(cratePieces(crate, 3, 0.2, 0)).toHaveLength(15)
    expect(cratePieces(makeCrate({ ...CRATE, lid: true }), 3, 0.2, 0)).toHaveLength(16)
  })

  it('packs parts onto as few sheets as it can, none touching and all inside the margins', () => {
    const pieces = cratePieces(makeCrate({ ...CRATE, length: 280, width: 180, height: 120 }), 2, 0.15, 0)
    const spots = packPieces(pieces, SHEET)
    expect(spots.flat()).toHaveLength(10)
    // two sides and two ends fill a sheet, and two bases another
    expect(spots.length).toBe(3)
    for (const sheet of spots) {
      const boxes = sheet.map((s) => {
        const p = pieces[s.piece]
        return { x: s.x, y: s.y, w: s.turned ? p.height : p.width, h: s.turned ? p.width : p.height }
      })
      for (const b of boxes) {
        expect(b.x).toBeGreaterThanOrEqual(SHEET.margin - 1e-9)
        expect(b.y).toBeGreaterThanOrEqual(SHEET.margin - 1e-9)
        expect(b.x + b.w).toBeLessThanOrEqual(SHEET.width - SHEET.margin + 1e-9)
        expect(b.y + b.h).toBeLessThanOrEqual(SHEET.height - SHEET.margin + 1e-9)
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]
          const b = boxes[j]
          const apart = a.x + a.w + SHEET.gap <= b.x + 1e-9 || b.x + b.w + SHEET.gap <= a.x + 1e-9 || a.y + a.h + SHEET.gap <= b.y + 1e-9 || b.y + b.h + SHEET.gap <= a.y + 1e-9
          expect(apart).toBe(true)
        }
      }
    }
  })

  it('turns a part a quarter when that is the only way it fits', () => {
    const spots = packPieces([{ name: 'Tall', width: 100, height: 400 }], SHEET)
    expect(spots[0][0].turned).toBe(true)
  })

  it('names the part that is larger than a sheet', () => {
    const pieces = cratePieces(makeCrate({ ...CRATE, length: 600, width: 400 }), 1, 0.2, 0)
    expect(() => packPieces(pieces, SHEET)).toThrow(/^The side, 606.2 × 155.7 mm, and the base, 606.2 × 406.2 mm, do not fit on a sheet of 498 × 319 mm/)
    expect(() => packPieces([{ name: 'Lid', width: 500, height: 100 }], SHEET)).toThrow(/^The lid, 500 × 100 mm, does not fit/)
  })

  it('saves one file a sheet, with red cut lines on a page the size of the sheet', () => {
    const made = crateSheets(cratePieces(makeCrate({ ...CRATE, lid: true }), 1, 0.15, 0), SHEET)
    expect(made.sheets.length).toBeGreaterThanOrEqual(2)
    expect(made.sheets.flatMap((s) => s.parts).reduce((a, p) => a + p.count, 0)).toBe(6)
    for (const sheet of made.sheets) {
      expect(sheet.page).toEqual({ x: 0, y: 0, width: 498, height: 319 })
      expect(usesColor(sheet.group, '#ff0000')).toBe(true)
    }
    expect(made.used).toBeGreaterThan(0.3)
    expect(made.used).toBeLessThan(1)
    expect(crateFileNames(1)).toEqual(['crate parts.svg'])
    expect(crateFileNames(3)).toEqual(['crate sheet 1 of 3.svg', 'crate sheet 2 of 3.svg', 'crate sheet 3 of 3.svg'])
  })
})
