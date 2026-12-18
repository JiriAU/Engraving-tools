import { describe, expect, it } from 'vitest'
import { type Subpath, emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { BED_PRESETS, type JigOptions, jigFiles, layoutJig, outlineItem, resizeOutline } from '../src/renderer/src/core/jig/layout'
import { CUT_COLOR, GUIDE_COLOR, SCORE_COLOR } from '../src/renderer/src/core/svg/laser'
import { rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

const BED = BED_PRESETS['s1-40w'].bed
const COASTERS: JigOptions = { bed: BED, item: { kind: 'circle', diameter: 100 }, clearance: 0.3, kerf: 0, spacing: 5, margin: 10, maxCount: null }

function boxOf(subs: Subpath[]) {
  return extendBox(emptyBox(), subs)
}
function byId(group: { children: unknown[] }, id: string): FlatPath {
  const found = (group.children as FlatPath[]).find((c) => c.id === id)
  if (!found) throw new Error(`no ${id}`)
  return found
}

describe('jig layout', () => {
  it('uses the S1 working areas from the xTool user guide', () => {
    expect(BED_PRESETS['s1-40w'].bed).toEqual({ width: 498, height: 319 })
    expect(BED_PRESETS['s1-20w'].bed).toEqual({ width: 498, height: 330 })
  })

  it('fits as many pockets as the bed holds and numbers them row by row', () => {
    const l = layoutJig(COASTERS)
    // pocket 100.6, pitch 105.6: (478 + 5) / 105.6 = 4.57 and (299 + 5) / 105.6 = 2.88
    expect([l.cols, l.rows]).toEqual([4, 2])
    expect(l.positions.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(l.positions[4].y).toBeGreaterThan(l.positions[3].y)
    expect(l.positions[1].x - l.positions[0].x).toBeCloseTo(105.6, 9)
  })

  it('centres the block of pockets on the bed and keeps the margin', () => {
    const l = layoutJig(COASTERS)
    const first = l.positions[0]
    const last = l.positions[l.positions.length - 1]
    expect(first.x - l.grow).toBeCloseTo(BED.width - (last.x + l.itemW + l.grow), 9)
    expect(first.y - l.grow).toBeCloseTo(BED.height - (last.y + l.itemH + l.grow), 9)
    expect(first.x - l.grow).toBeGreaterThanOrEqual(10)
  })

  it('stops at the number of items asked for', () => {
    expect(layoutJig({ ...COASTERS, maxCount: 3 })).toMatchObject({ cols: 3, rows: 1 })
    const six = layoutJig({ ...COASTERS, maxCount: 6 })
    expect([six.cols, six.rows, six.positions.length]).toEqual([4, 2, 6])
    expect(layoutJig({ ...COASTERS, maxCount: 99 }).positions).toHaveLength(8)
  })

  it('says why nothing fits', () => {
    expect(() => layoutJig({ ...COASTERS, item: { kind: 'circle', diameter: 400 } })).toThrow(/does not fit/)
    expect(() => layoutJig({ ...COASTERS, item: { kind: 'circle', diameter: 0 } })).toThrow(/size of the item/)
    expect(() => layoutJig({ ...COASTERS, spacing: -1 })).toThrow(/negative/)
  })

  it('warns about a thin strip between pockets', () => {
    expect(layoutJig({ ...COASTERS, spacing: 2 }).warnings.join(' ')).toMatch(/3 mm/)
    expect(layoutJig(COASTERS).warnings).toEqual([])
  })
})

describe('jig files', () => {
  it('draws each pocket smaller by half the kerf, so it comes out item plus clearance', () => {
    const o = { ...COASTERS, kerf: 0.2 }
    const l = layoutJig(o)
    const { jig } = jigFiles(o, l, true)
    const pockets = byId(jig, 'pockets')
    expect(pockets.style.stroke).toBe(CUT_COLOR)
    const one = boxOf([pockets.subpaths[0]])
    // drawn 100 + 2 * (0.3 - 0.1); the beam then widens it by 0.2 to 100.6
    expect(one.maxX - one.minX).toBeCloseTo(100.4, 6)
    expect(one.maxX - one.minX + o.kerf).toBeCloseTo(l.itemW + 2 * o.clearance, 6)
  })

  it('grows a rounded rectangle with its corners and leaves square corners square', () => {
    const o: JigOptions = { ...COASTERS, item: { kind: 'rect', width: 80, height: 50, radius: 5 } }
    const l = layoutJig(o)
    const pocket = byId(jigFiles(o, l, false).jig, 'pockets').subpaths[0]
    const b = boxOf([pocket])
    expect([b.maxX - b.minX, b.maxY - b.minY].map((v) => +v.toFixed(6))).toEqual([80.6, 50.6])
    expect(pocket.segs.length).toBeGreaterThan(4)
    const square: JigOptions = { ...o, item: { kind: 'rect', width: 80, height: 50, radius: 0 } }
    expect(byId(jigFiles(square, layoutJig(square), false).jig, 'pockets').subpaths[0].segs.length).toBeLessThanOrEqual(4)
  })

  it('keeps everything on the bed, with numbers clear of the pockets', () => {
    const l = layoutJig(COASTERS)
    const files = jigFiles(COASTERS, l, true)
    const numbers = byId(files.jig, 'pocket-numbers')
    expect(numbers.style.stroke).toBe(SCORE_COLOR)
    const all = boxOf((files.combined.children as FlatPath[]).flatMap((c) => c.subpaths))
    expect(all.minX).toBeGreaterThanOrEqual(0)
    expect(all.minY).toBeGreaterThanOrEqual(0)
    expect(all.maxX).toBeLessThanOrEqual(BED.width)
    expect(all.maxY).toBeLessThanOrEqual(BED.height)
    // the first number sits wholly above the first pocket
    const firstPocketTop = l.positions[0].y - l.grow
    const firstNumber = boxOf(numbers.subpaths.slice(0, 2))
    expect(firstNumber.maxY).toBeLessThan(firstPocketTop)
  })

  it('leaves the numbers off when the strip is too thin for them', () => {
    const o = { ...COASTERS, spacing: 2.5 }
    const files = jigFiles(o, layoutJig(o), true)
    expect((files.jig.children as FlatPath[]).map((c) => c.id)).toEqual(['pockets'])
  })

  it('makes a template of guides only, and a combined file with both', () => {
    const l = layoutJig(COASTERS)
    const files = jigFiles(COASTERS, l, true)
    expect((files.template.children as FlatPath[]).every((c) => c.style.stroke === GUIDE_COLOR)).toBe(true)
    const outline = boxOf([byId(files.template, 'item-outlines').subpaths[0]])
    expect(outline.maxX - outline.minX).toBeCloseTo(100, 6)
    const bed = boxOf(byId(files.template, 'bed').subpaths)
    expect([bed.maxX, bed.maxY]).toEqual([BED.width, BED.height])
    expect((files.combined.children as FlatPath[]).map((c) => c.id)).toEqual(['bed', 'item-outlines', 'centres', 'pocket-numbers', 'pockets'])
  })
})

describe('drawn item outlines', () => {
  const drawn = rectPath(50, 20, 200, 100)

  it('moves an outline to the corner and scales it to millimetres', () => {
    const item = outlineItem(drawn, 0.5)
    expect(item).toMatchObject({ kind: 'outline', width: 100, height: 50 })
    if (item?.kind !== 'outline') throw new Error('expected an outline')
    const b = boxOf(item.subpaths)
    expect([b.minX, b.minY, b.maxX, b.maxY]).toEqual([0, 0, 100, 50])
    expect(outlineItem([], 1)).toBeNull()
  })

  it('resizes keeping proportions', () => {
    const item = outlineItem(drawn, 0.5)
    if (item?.kind !== 'outline') throw new Error('expected an outline')
    const bigger = resizeOutline(item, 150)
    expect(bigger).toMatchObject({ width: 150, height: 75 })
    // with no clearance and no kerf the pocket is the outline as drawn
    const o: JigOptions = { ...COASTERS, item: bigger, clearance: 0, kerf: 0 }
    const l = layoutJig(o)
    expect(l.drawnGrow).toBe(0)
    const pocket = boxOf([byId(jigFiles(o, l, false).jig, 'pockets').subpaths[0]])
    expect(pocket.maxX - pocket.minX).toBeCloseTo(150, 6)
  })

  it('grows a drawn pocket by the clearance and shrinks it by half the kerf, like the other shapes', () => {
    const item = outlineItem(drawn, 0.5)
    if (item?.kind !== 'outline') throw new Error('expected an outline')
    const o: JigOptions = { ...COASTERS, item, clearance: 0.5, kerf: 0.2 }
    const l = layoutJig(o)
    expect(l.grow).toBe(0.5)
    expect(l.drawnGrow).toBeCloseTo(0.4, 9)
    expect(l.warnings.join(' ')).not.toMatch(/as drawn/)
    const files = jigFiles(o, l, false)
    const pocket = boxOf([byId(files.jig, 'pockets').subpaths[0]])
    expect(pocket.maxX - pocket.minX).toBeCloseTo(100.8, 2)
    expect(pocket.maxY - pocket.minY).toBeCloseTo(50.8, 2)
    // the green guide still shows the item itself, centred in its pocket
    const guide = boxOf([byId(files.template, 'item-outlines').subpaths[0]])
    expect(guide.maxX - guide.minX).toBeCloseTo(100, 6)
    expect(guide.minX - pocket.minX).toBeCloseTo(0.4, 2)
    // pockets sit a full clearance apart from their neighbours' spacing, as for circles
    const second = boxOf([byId(files.jig, 'pockets').subpaths[1]])
    expect(second.minX - pocket.maxX).toBeCloseTo(o.spacing + 2 * (l.grow - l.drawnGrow), 2)
  })

  it('refuses a kerf that eats the whole pocket', () => {
    const item = outlineItem(rectPath(0, 0, 4, 4), 1)
    if (item?.kind !== 'outline') throw new Error('expected an outline')
    expect(() => layoutJig({ ...COASTERS, item, clearance: 0, kerf: 5 })).toThrow(/kerf is larger/)
  })
})
