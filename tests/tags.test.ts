// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { type Subpath, emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { regionArea, regionBounds, regionOf } from '../src/renderer/src/core/shape/region'
import { flattenSvg } from '../src/renderer/src/core/svg/flatten'
import { CUT_COLOR, ENGRAVE_COLOR, GUIDE_COLOR, SCORE_COLOR } from '../src/renderer/src/core/svg/laser'
import { parseSvg } from '../src/renderer/src/core/svg/parse'
import { rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatGroup, FlatPath } from '../src/renderer/src/core/svg/types'
import { fillText, guessColumns, parseTable, parseTagList, tableToList, tagNumber, tagRows, usesFields } from '../src/renderer/src/core/tags/list'
import { nearestInside, spanAcross, spanDown, spans, tagOutline } from '../src/renderer/src/core/tags/shapes'
import { layoutSheets, sheetFile, sheetFileNames, tagPreview } from '../src/renderer/src/core/tags/sheet'
import { TAG_DEFAULTS, type TagDesign, drawTag, fitTag, summarizeTags, tagFrame } from '../src/renderer/src/core/tags/tag'
import { MAX_ASSET_CHARS, normalizeDesign, parseTemplates, serializeTemplates, upsertTemplate } from '../src/renderer/src/core/tags/templates'
import { openFont } from '../src/renderer/src/core/text/font'
import { arcLine, setBlock, setLine } from '../src/renderer/src/core/text/line'
import { TEST_FONT } from './fixtures/testFont'

// Every letter of the test font is a block: capitals 0.7 em tall and 0.5 em wide in a 0.6 em cell.
// At a capital height of 7 mm a letter is 5 mm wide and the next starts 6 mm on.
const font = openFont(TEST_FONT)
const NONE = { outline: null, logo: null }
const ROW = { name: '', second: '', number: '' }

function boxOf(subpaths: Subpath[]): { minX: number; minY: number; maxX: number; maxY: number } {
  return extendBox(emptyBox(), subpaths)
}

/** A design with one line of plain text and nothing else, to change from. */
function design(patch: Partial<TagDesign> = {}): TagDesign {
  return {
    ...TAG_DEFAULTS,
    shape: { kind: 'rect', width: 60, height: 30, radius: 0 },
    margin: 2,
    lines: [
      { text: '{name}', height: 7, path: 'straight' },
      { text: '{second}', height: 3.5, path: 'straight' },
      { text: '', height: 3.5, path: 'straight' }
    ],
    ...patch
  }
}

describe('tag shapes', () => {
  it('draws each shape in its box', () => {
    for (const kind of ['rect', 'rounded', 'oval', 'shield', 'bone'] as const) {
      const o = tagOutline({ kind, width: 60, height: 30, radius: 5 })
      const b = regionBounds(o.region)
      expect(b, kind).not.toBeNull()
      expect([b!.x, b!.y, b!.width, b!.height].map((v) => +v.toFixed(1) + 0), kind).toEqual([0, 0, 60, 30])
      expect(boxOf(o.curves).maxX, kind).toBeCloseTo(60, 1)
    }
    expect(regionArea(tagOutline({ kind: 'rect', width: 60, height: 30, radius: 0 }).region)).toBeCloseTo(1800, 6)
    // rounding the corners takes (4 - pi) r^2 off
    expect(regionArea(tagOutline({ kind: 'rounded', width: 60, height: 30, radius: 5 }).region)).toBeCloseTo(1800 - (4 - Math.PI) * 25, 0)
  })

  it('makes a circle as wide as asked, whatever the height says', () => {
    const o = tagOutline({ kind: 'circle', width: 40, height: 10, radius: 0 })
    expect([o.width, o.height]).toEqual([40, 40])
    // the polygon the maths works on is a hair inside the true circle
    expect(regionArea(o.region)).toBeGreaterThan(Math.PI * 400 - 2)
    expect(regionArea(o.region)).toBeLessThan(Math.PI * 400)
    expect(o.curves).toHaveLength(1)
  })

  it('makes a bone one piece with a waist, the same left and right', () => {
    const o = tagOutline({ kind: 'bone', width: 60, height: 30, radius: 0 })
    expect(o.region).toHaveLength(1)
    const middle = spanDown(o.region, 30, 15)!
    const end = spans(o.region, 8, true)
    expect(middle.to - middle.from).toBeLessThan(20)
    // through a knob the bone is the full height; the notch between the knobs is closed over
    expect(end[end.length - 1].to - end[0].from).toBeCloseTo(30, 0)
    const left = spanAcross(o.region, 15, 30)!
    expect(left.from).toBeCloseTo(60 - left.to, 1)
  })

  it('scales an own outline to the width and lets the height follow', () => {
    const own = rectPath(10, 10, 200, 50)
    const o = tagOutline({ kind: 'outline', width: 80, height: 999, radius: 0 }, own)
    expect(o.width).toBe(80)
    expect(o.height).toBeCloseTo(20, 6)
    const b = regionBounds(o.region)!
    expect([b.x, b.y].map((v) => +v.toFixed(6) + 0)).toEqual([0, 0])
    expect(() => tagOutline({ kind: 'outline', width: 80, height: 20, radius: 0 }, null)).toThrow(/outline/)
  })

  it('asks for a size', () => {
    expect(() => tagOutline({ kind: 'rect', width: 0, height: 30, radius: 0 })).toThrow(/width/)
    expect(() => tagOutline({ kind: 'oval', width: 30, height: 0, radius: 0 })).toThrow(/height/)
  })

  it('finds what a line crosses, and the nearest point inside', () => {
    const ring = regionOf([...rectPath(0, 0, 10, 10), ...rectPath(20, 0, 10, 10)])
    expect(spans(ring, 5, false)).toEqual([
      { from: 0, to: 10 },
      { from: 20, to: 30 }
    ])
    expect(spanAcross(ring, 5, 25)).toEqual({ from: 20, to: 30 })
    expect(spanAcross(ring, 5, 15)).toBeNull()
    expect(spanDown(ring, 5, 5)).toEqual({ from: 0, to: 10 })
    expect(nearestInside(ring, { x: 5, y: 5 })).toEqual({ x: 5, y: 5 })
    const near = nearestInside(ring, { x: 14, y: -3 })!
    expect([near.x, near.y].map((v) => +v.toFixed(6) + 0)).toEqual([10, 0])
    expect(nearestInside([], { x: 0, y: 0 })).toBeNull()
  })
})

describe('the list a batch is made from', () => {
  it('reads a name, a second line and a number from each line', () => {
    expect(parseTagList('Anna\tWorkshop lead\t17\n\n  Ben | Sales \nRex||0042\n \t \n')).toEqual([
      { name: 'Anna', second: 'Workshop lead', number: '17' },
      { name: 'Ben', second: 'Sales', number: '' },
      { name: 'Rex', second: '', number: '0042' }
    ])
  })

  it('reads a spreadsheet and guesses its columns from the headings', () => {
    const table = parseTable('Serial;Full name;Job title\n7;"Novak; Anna";Lead\n8;Ben;\n\n')
    expect(table).toHaveLength(3)
    const map = guessColumns(table)
    expect(map).toEqual({ name: 1, second: 2, number: 0, heading: true })
    expect(tableToList(table, map)).toBe('Novak; Anna\tLead\t7\nBen\t\t8')
  })

  it('takes the columns in order when there are no headings to go by', () => {
    const table = parseTable('Anna,Lead\nBen,Sales')
    const map = guessColumns(table)
    expect(map).toEqual({ name: 0, second: 1, number: -1, heading: false })
    expect(tableToList(table, map)).toBe('Anna\tLead\nBen\tSales')
    // a column can be left out
    expect(tableToList(table, { ...map, second: -1 })).toBe('Anna\nBen')
  })

  it('counts up, or uses the number a tag brings', () => {
    const n = { start: 98, digits: 4 }
    expect(tagNumber(ROW, 0, n)).toBe('0098')
    expect(tagNumber(ROW, 2, n)).toBe('0100')
    expect(tagNumber({ ...ROW, number: 'A-7' }, 5, n)).toBe('A-7')
    expect(tagNumber(ROW, 3, { start: 1, digits: 0 })).toBe('4')
    expect(tagNumber(ROW, 0, { start: 12345, digits: 3 })).toBe('12345')
  })

  it('puts each tag’s values into a line of text', () => {
    const row = { name: 'Rex', second: '0400 123 456', number: '' }
    expect(fillText('{name}', row, '007')).toBe('Rex')
    expect(fillText('No. {NUMBER} / {Name}', row, '007')).toBe('No. 007 / Rex')
    expect(fillText('{second}', { ...row, second: '' }, '1')).toBe('')
    expect(fillText('Plain {text}', row, '1')).toBe('Plain {text}')
    expect(usesFields('Room {number}')).toBe(true)
    expect(usesFields('Staff only')).toBe(false)
  })

  it('makes a number of blank tags when there is no list', () => {
    expect(tagRows('', 3)).toEqual([ROW, ROW, ROW])
    expect(tagRows('Anna\nBen', 50)).toHaveLength(2)
    expect(tagRows('', 0)).toHaveLength(1)
    expect(tagRows('', 1e9)).toHaveLength(2000)
  })
})

describe('text on a line and on an arc', () => {
  it('sets a straight line at the letter height asked for', () => {
    const line = setLine(font, 'HHH', 7)
    expect([line.minX, line.maxX].map((v) => +v.toFixed(6))).toEqual([0, 17])
    const b = boxOf(line.subpaths)
    expect([b.minY, b.maxY].map((v) => +v.toFixed(6) + 0)).toEqual([-7, 0])
  })

  it('sets lines under each other, each against the same upright line', () => {
    // HHH is 17 wide and H is 5; the second baseline is a letter height and half as much again below the first
    const centred = boxOf(setBlock(font, 'HHH\nH', 7, 0.5, 'centre'))
    expect([centred.minX, centred.maxX, centred.minY, centred.maxY].map((v) => +v.toFixed(6))).toEqual([-8.5, 8.5, -7, 10.5])
    const second = boxOf(setBlock(font, '\nH', 7, 0.5, 'centre'))
    expect([second.minX, second.maxX, second.minY, second.maxY].map((v) => +v.toFixed(6))).toEqual([-2.5, 2.5, 3.5, 10.5])
    expect(+boxOf(setBlock(font, 'HHH\nH', 7, 0.5, 'left')).minX.toFixed(6)).toBe(0)
    expect(+boxOf(setBlock(font, 'HHH\nH', 7, 0.5, 'right')).maxX.toFixed(6) + 0).toBe(0)
    expect(setBlock(font, '  \n', 7, 0.5, 'centre')).toEqual([])
  })

  it('stands letters on a circle along the top', () => {
    const arc = arcLine(font, 'HHH', 7, 30, 'top')
    expect(arc.scale).toBe(1)
    // three cells of 6 mm along a circle of radius 30
    expect(arc.angle).toBeCloseTo(18 / 30, 9)
    expect(arc.subpaths).toHaveLength(3)
    for (const sp of arc.subpaths) {
      for (const p of [sp.start, ...sp.segs.map((s) => s.p)]) {
        const r = Math.hypot(p.x, p.y)
        expect(r).toBeGreaterThan(29.99)
        // each letter is stiff and turns about the middle of its 6 mm cell: its far corner is 3 mm off that line
        expect(r).toBeLessThan(Math.hypot(37, 3) + 0.01)
        expect(p.y).toBeLessThan(0)
      }
    }
    // the middle letter is upright at the very top, half a cell gap to the left of centre
    const mid = boxOf([arc.subpaths[1]])
    expect([mid.minX, mid.maxX, mid.minY, mid.maxY].map((v) => +v.toFixed(6))).toEqual([-3, 2, -37, -30])
    // letters read left to right
    expect(boxOf([arc.subpaths[0]]).maxX).toBeLessThan(mid.minX + 0.5)
  })

  it('hangs letters inside the circle along the bottom, still reading left to right', () => {
    const arc = arcLine(font, 'HHH', 7, 30, 'bottom')
    const mid = boxOf([arc.subpaths[1]])
    expect([mid.minX, mid.maxX, mid.minY, mid.maxY].map((v) => +v.toFixed(6))).toEqual([-3, 2, 23, 30])
    expect(boxOf([arc.subpaths[0]]).maxX).toBeLessThan(mid.minX + 0.5)
    // a stiff letter touches the circle at the middle of its cell, so its corners are a hair outside
    for (const sp of arc.subpaths) for (const p of [sp.start, ...sp.segs.map((s) => s.p)]) expect(Math.hypot(p.x, p.y)).toBeLessThan(Math.hypot(30, 3) + 0.01)
  })

  it('shrinks text that would run too far round', () => {
    const long = 'H'.repeat(20)
    const arc = arcLine(font, long, 7, 20, 'top', Math.PI)
    expect(arc.scale).toBeCloseTo((20 * Math.PI) / 120, 9)
    expect(arc.angle).toBeCloseTo(Math.PI, 9)
    expect(arcLine(font, '', 7, 20, 'top').subpaths).toEqual([])
  })
})

describe('the parts of a tag', () => {
  it('puts one hole at the top, in the middle', () => {
    const f = tagFrame(design({ holes: 'top', holeDiameter: 4, holeEdge: 3 }), NONE)
    expect(f.holes).toHaveLength(1)
    expect([f.holes[0].x, f.holes[0].y, f.holes[0].r].map((v) => +v.toFixed(3))).toEqual([30, 5, 2])
    expect(f.warnings).toEqual([])
  })

  it('puts holes at the sides, the top corners or all four corners', () => {
    const at = (holes: TagDesign['holes']): number[][] => tagFrame(design({ holes, holeDiameter: 4, holeEdge: 3 }), NONE).holes.map((h) => [+h.x.toFixed(3), +h.y.toFixed(3)])
    expect(at('sides')).toEqual([
      [5, 15],
      [55, 15]
    ])
    expect(at('top2')).toEqual([
      [5, 5],
      [55, 5]
    ])
    expect(at('corners')).toEqual([
      [5, 5],
      [55, 5],
      [55, 25],
      [5, 25]
    ])
    expect(at('none')).toEqual([])
  })

  it('keeps holes inside a round tag', () => {
    const round = design({ shape: { kind: 'circle', width: 40, height: 40, radius: 0 }, holes: 'corners', holeDiameter: 3, holeEdge: 2 })
    const f = tagFrame(round, NONE)
    expect(f.holes).toHaveLength(4)
    // each hole sits on a diagonal, its edge 2 mm from the edge of the tag
    for (const h of f.holes) expect(Math.hypot(h.x - 20, h.y - 20)).toBeCloseTo(20 - 2 - 1.5, 1)
    const top = tagFrame({ ...round, holes: 'top' }, NONE).holes[0]
    expect([top.x, top.y].map((v) => +v.toFixed(1))).toEqual([20, 3.5])
  })

  it('warns about holes that do not fit, crowd each other or leave too little material', () => {
    expect(tagFrame(design({ holes: 'top', holeDiameter: 40 }), NONE).warnings.join(' ')).toMatch(/do not fit/)
    const narrow = design({ shape: { kind: 'rect', width: 12, height: 30, radius: 0 }, holes: 'sides', holeDiameter: 4, holeEdge: 2 })
    expect(tagFrame(narrow, NONE).warnings.join(' ')).toMatch(/run into each other/)
    expect(tagFrame(design({ holes: 'top', holeEdge: 1 }), NONE).warnings.join(' ')).toMatch(/tears out/)
  })

  it('draws a border as a scored line or an engraved band', () => {
    const line = tagFrame(design({ border: 'line', borderInset: 2 }), NONE)
    expect(line.borderBand).toEqual([])
    const b = boxOf(line.borderLine)
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(2))).toEqual([2, 2, 58, 28])
    const band = tagFrame(design({ border: 'band', borderInset: 2, borderWidth: 1 }), NONE)
    expect(band.borderLine).toEqual([])
    // an outer and an inner edge
    expect(band.borderBand).toHaveLength(2)
    expect(regionArea(regionOf(band.borderBand, 'evenodd'))).toBeCloseTo(56 * 26 - 54 * 24, 1)
    expect(() => tagFrame(design({ border: 'line', borderInset: 20 }), NONE)).toThrow(/no room/)
  })

  it('gives text the room inside the margin, the border and any hole on the way', () => {
    expect(tagFrame(design(), NONE).textBox).toEqual({ x: 2, y: 2, width: 56, height: 26 })
    const bordered = tagFrame(design({ border: 'band', borderInset: 1, borderWidth: 1 }), NONE).textBox
    expect([bordered.x, bordered.y, bordered.width, bordered.height].map((v) => +v.toFixed(6))).toEqual([4, 4, 52, 22])
    // a hole at the top: text starts below the hole and its clearance
    const holed = tagFrame(design({ holes: 'top', holeDiameter: 4, holeEdge: 3 }), NONE).textBox
    expect(holed.y).toBeCloseTo(5 + 2 + 2, 1)
    expect(holed.y + holed.height).toBeCloseTo(28, 6)
    expect(() => tagFrame(design({ margin: 20 }), NONE)).toThrow(/no room/)
  })

  it('seats a QR code at a side and gives the text the rest', () => {
    const left = tagFrame(design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 16, place: 'left' } }), NONE)
    expect(left.qrBox).toEqual({ x: 2, y: 7, width: 16, height: 16 })
    expect(left.textBox).toEqual({ x: 20, y: 2, width: 38, height: 26 })
    const bottom = tagFrame(design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 10, place: 'bottom', dx: 3 } }), NONE)
    expect(bottom.qrBox).toEqual({ x: 28, y: 18, width: 10, height: 10 })
    expect(bottom.textBox).toEqual({ x: 2, y: 2, width: 56, height: 14 })
    const centre = tagFrame(design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 10, place: 'centre' } }), NONE)
    expect(centre.qrBox).toEqual({ x: 25, y: 10, width: 10, height: 10 })
    expect(centre.textBox).toEqual({ x: 2, y: 2, width: 56, height: 26 })
    expect(left.warnings).toEqual([])
  })

  it('moves a code inward where a round tag is too narrow for it', () => {
    const f = tagFrame(design({ shape: { kind: 'circle', width: 50, height: 50, radius: 0 }, qr: { ...TAG_DEFAULTS.qr, on: true, size: 14, place: 'left' } }), NONE)
    const q = f.qrBox!
    // its corners are just inside the circle of radius 25 - 2
    expect(Math.hypot(q.x - 25, q.y - 25)).toBeCloseTo(23, 0)
    expect(f.warnings).toEqual([])
  })

  it('warns when a code is too big for the tag', () => {
    const f = tagFrame(design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 40, place: 'left' } }), NONE)
    expect(f.warnings.join(' ')).toMatch(/QR code reaches past the margin/)
  })

  it('places a logo at the width asked for, beside a code', () => {
    const logo = flattenSvg(parseSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect x="2" y="2" width="16" height="8" fill="#000"/></svg>'))
    const d = design({ logo: { on: true, size: 12, place: 'left', dx: 0, dy: 0 }, qr: { ...TAG_DEFAULTS.qr, on: true, size: 10, place: 'left' } })
    const f = tagFrame(d, { outline: null, logo })
    expect(f.logo!.box).toEqual({ x: 2, y: 12, width: 12, height: 6 })
    // the code comes after the logo, and the text after both
    expect(f.qrBox).toEqual({ x: 16, y: 10, width: 10, height: 10 })
    expect(f.textBox.x).toBe(28)
    const drawn = boxOf((f.logo!.group.children[0] as FlatPath).subpaths)
    expect([drawn.minX, drawn.minY, drawn.maxX, drawn.maxY].map((v) => +v.toFixed(6))).toEqual([2, 12, 14, 18])
    // without a file there is no logo, and the text keeps the room
    expect(tagFrame(d, NONE).logo).toBeNull()
  })
})

describe('the text of a tag', () => {
  const anna = { name: 'HAHA', second: '', number: '' }

  it('centres one line in the tag at its letter height', () => {
    const f = tagFrame(design(), NONE)
    const tag = drawTag(f, design(), font, anna, 0, true)
    const b = boxOf(tag.text)
    // four letters: 23 mm of ink
    expect([b.minX, b.maxX, b.minY, b.maxY].map((v) => +v.toFixed(2))).toEqual([18.5, 41.5, 11.5, 18.5])
    expect(tag).toMatchObject({ scale: 1, smallest: 7, noRoom: false, missing: [], warnings: [] })
  })

  it('stacks the lines and centres them together; a line with nothing in it takes no room', () => {
    const f = tagFrame(design(), NONE)
    const two = drawTag(f, design(), font, { name: 'HAHA', second: 'AHA', number: '' }, 0)
    const b = boxOf(two.text)
    // 7 + 2.5 + 3.5 = 13 mm high, centred on 15
    expect([b.minY, b.maxY].map((v) => +v.toFixed(2))).toEqual([8.5, 21.5])
    expect(two.smallest).toBe(3.5)
  })

  it('shrinks a long name to the room, about the middle of its line', () => {
    const d = design()
    const f = tagFrame(d, NONE)
    const long = { name: 'H'.repeat(12), second: '', number: '' }
    const tag = drawTag(f, d, font, long, 0, true)
    // 71 mm of ink into 56 mm
    expect(tag.scale).toBeCloseTo(56 / 71, 6)
    expect(tag.smallest).toBeCloseTo((7 * 56) / 71, 6)
    const b = boxOf(tag.text)
    expect([b.minX, b.maxX].map((v) => +v.toFixed(2))).toEqual([2, 58])
    expect((b.minY + b.maxY) / 2).toBeCloseTo(15, 2)
    expect(tag.warnings).toEqual([])
    expect(fitTag(f, d, font, long, 0).scale).toBeCloseTo(tag.scale, 9)
  })

  it('gives a line on a round tag only the width the circle has at its height', () => {
    const d = design({ shape: { kind: 'circle', width: 40, height: 40, radius: 0 }, lineGap: 4 })
    const f = tagFrame(d, NONE)
    const fit = (row: typeof anna): number => fitTag(f, d, font, row, 0).scale
    // six letters are 35 mm: they just fit across the middle of a safe area 36 mm across
    expect(fit({ name: 'HHHHHH', second: '', number: '' })).toBe(1)
    // with a second line the first moves up, where the circle is narrower
    const moved = fit({ name: 'HHHHHH', second: 'HH', number: '' })
    expect(moved).toBeGreaterThan(0.9)
    expect(moved).toBeLessThan(0.96)
  })

  it('moves text aside for a code', () => {
    const d = design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 16, place: 'left', content: 'https://example.com/{number}' } })
    const f = tagFrame(d, NONE)
    const tag = drawTag(f, d, font, { name: 'HHH', second: '', number: '' }, 4, true)
    const b = boxOf(tag.text)
    expect((b.minX + b.maxX) / 2).toBeCloseTo(39, 2)
    expect(tag.number).toBe('005')
    expect(tag.qr.length).toBeGreaterThan(5)
    const q = boxOf(tag.qr)
    // the code keeps its empty border inside the 16 mm
    expect(q.minX).toBeGreaterThan(2.5)
    expect(q.maxX).toBeLessThan(17.5)
    expect(tag.square).toBeCloseTo(16 / (25 + 8), 6)
    expect(tag.warnings).toEqual([])
    // another number gives another code
    const other = drawTag(f, d, font, { name: 'HHH', second: '', number: '' }, 5)
    expect(JSON.stringify(other.qr)).not.toBe(JSON.stringify(tag.qr))
  })

  it('reports a code with nothing in it', () => {
    const d = design({ qr: { ...TAG_DEFAULTS.qr, on: true, content: '{second}' } })
    expect(fitTag(tagFrame(d, NONE), d, font, anna, 0).qrError).toMatch(/nothing in it/)
  })

  it('runs text round a round tag, clear of a hole at the top', () => {
    const d = design({
      shape: { kind: 'circle', width: 50, height: 50, radius: 0 },
      holes: 'top',
      holeDiameter: 4,
      holeEdge: 2,
      lines: [
        { text: 'HHH', height: 4, path: 'arcTop' },
        { text: '{name}', height: 5, path: 'straight' },
        { text: 'HHHH', height: 4, path: 'arcBottom' }
      ]
    })
    const f = tagFrame(d, NONE)
    // the top arc stays below the hole (edge 2 + hole 4 + margin 2), the bottom one a margin from the edge
    expect(f.arc.top).toBeCloseTo(25 - 8, 1)
    expect(f.arc.bottom).toBeCloseTo(23, 1)
    const tag = drawTag(f, d, font, anna, 0, true)
    expect(tag.warnings).toEqual([])
    const far = Math.max(...tag.text.flatMap((sp) => [sp.start, ...sp.segs.map((s) => s.p)]).map((p) => Math.hypot(p.x - 25, p.y - 25)))
    // stiff letters on a curve: their corners reach a hair past the circle
    expect(far).toBeLessThan(23.2)
    const b = boxOf(tag.text)
    expect(b.minY).toBeGreaterThan(8)
    expect(b.maxY).toBeGreaterThan(44)
  })

  it('warns when the text of the tag on show is pushed into the margin', () => {
    // moved sideways the line shrinks to the room that is left; moved off the bottom it has none
    const aside = design({ textDx: 22 })
    expect(drawTag(tagFrame(aside, NONE), aside, font, anna, 0, true)).toMatchObject({ noRoom: false, warnings: [] })
    const d = design({ textDy: 12 })
    const tag = drawTag(tagFrame(d, NONE), d, font, anna, 0, true)
    expect(tag.noRoom).toBe(true)
    expect(tag.warnings.join(' ')).toMatch(/reaches into the margin/)
  })

  it('names the letters the font cannot draw', () => {
    const d = design()
    expect(fitTag(tagFrame(d, NONE), d, font, { name: 'AŽH', second: '', number: '' }, 0).missing).toEqual(['Ž'])
  })

  it('sums up a whole batch', () => {
    const d = design({ qr: { ...TAG_DEFAULTS.qr, on: true, size: 16, place: 'left', content: '{second}' } })
    const rows = [
      { name: 'HHH', second: 'A', number: '' },
      { name: 'H'.repeat(10), second: '', number: '' },
      { name: 'H'.repeat(14), second: 'B', number: '' }
    ]
    const sum = summarizeTags(tagFrame(d, NONE), d, font, rows)
    expect(sum).toMatchObject({ count: 3, shrunk: 2, noRoom: [], qrFailed: [2], tightest: 2 })
    // the longest name: 83 mm of ink in the 38 mm beside the code
    expect(sum.smallestLetters).toBeCloseTo((7 * 38) / 83, 6)
    expect(sum.qrReason).toMatch(/nothing in it/)
    expect(sum.smallestSquare).toBeCloseTo(16 / 29, 6)
  })

  it('makes tags without a font when there is no text to set', () => {
    const d = design({ lines: [] })
    const tag = drawTag(tagFrame(d, NONE), d, null, ROW, 0, true)
    expect(tag).toMatchObject({ text: [], scale: 1, smallest: 0 })
  })
})

describe('sheets of tags', () => {
  const sheet = { width: 300, height: 200, margin: 5, gap: 3 }

  it('fills a sheet row by row from the top-left corner', () => {
    const l = layoutSheets({ width: 60, height: 30 }, 40, sheet)
    expect(l).toMatchObject({ cols: 4, rows: 5, perSheet: 20, sheets: 2, warnings: [] })
    expect(l.places.slice(0, 5)).toEqual([
      { x: 5, y: 5 },
      { x: 68, y: 5 },
      { x: 131, y: 5 },
      { x: 194, y: 5 },
      { x: 5, y: 38 }
    ])
    expect(layoutSheets({ width: 60, height: 30 }, 41, sheet).sheets).toBe(3)
    expect(layoutSheets({ width: 60, height: 30 }, 0, sheet).sheets).toBe(1)
  })

  it('says when a tag does not fit, and warns about tags that touch', () => {
    expect(() => layoutSheets({ width: 400, height: 30 }, 1, sheet)).toThrow(/does not fit/)
    expect(() => layoutSheets({ width: 60, height: 30 }, 1, { ...sheet, width: 0 })).toThrow(/size of the sheet/)
    expect(layoutSheets({ width: 60, height: 30 }, 1, { ...sheet, gap: 0 }).warnings.join(' ')).toMatch(/less than 1 mm/)
  })

  const d = design({ border: 'line', holes: 'top' })
  const frame = tagFrame(d, NONE)
  const tags = ['HAHA', 'AHA'].map((name, i) => drawTag(frame, d, font, { name, second: '', number: '' }, i))
  const layout = layoutSheets(frame, 2, sheet)
  const colours = (g: FlatGroup): (string | null)[] => g.children.map((c) => ((c as FlatGroup).children[0] as FlatPath).style?.stroke ?? null)

  it('writes engraving, scoring and cutting as groups in that order, each in its colour', () => {
    const file = sheetFile(frame, tags, layout, sheet, true)
    expect(file.page).toEqual({ x: 0, y: 0, width: 300, height: 200 })
    expect(file.group.children.map((c) => (c as FlatGroup).id)).toEqual(['engrave', 'score', 'cut'])
    expect(colours(file.group).slice(1)).toEqual([SCORE_COLOR, CUT_COLOR])
    const engrave = file.group.children[0] as FlatGroup
    expect(engrave.children).toHaveLength(2)
    const first = (engrave.children[0] as FlatGroup).children[0] as FlatPath
    expect(first.style.fill).toBe(ENGRAVE_COLOR)
    // the second tag's text is one place to the right
    const second = (engrave.children[1] as FlatGroup).children[0] as FlatPath
    expect(boxOf(second.subpaths).minX).toBeGreaterThan(68)
    // two outlines and two holes to cut
    const cut = (file.group.children[2] as FlatGroup).children[0] as FlatPath
    expect(cut.subpaths).toHaveLength(4)
    const b = boxOf(cut.subpaths)
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(6))).toEqual([5, 5, 128, 35])
  })

  it('only shows the edge as a guide for ready-made blanks', () => {
    const file = sheetFile(frame, tags, layout, sheet, false)
    expect(file.group.children.map((c) => (c as FlatGroup).id)).toEqual(['engrave', 'score', 'guide'])
    expect(colours(file.group)[2]).toBe(GUIDE_COLOR)
  })

  it('shows one tag on its own', () => {
    const one = tagPreview(frame, tags[0], true)
    expect(one.page).toEqual({ x: 0, y: 0, width: 60, height: 30 })
    expect(one.group.children).toHaveLength(3)
  })

  it('names the files of a batch', () => {
    expect(sheetFileNames('Staff badges', 1)).toEqual(['Staff badges.svg'])
    expect(sheetFileNames('Staff: badges?', 2)).toEqual(['Staff_ badges_ sheet 1.svg', 'Staff_ badges_ sheet 2.svg'])
    expect(sheetFileNames('  ', 12)[9]).toBe('tags sheet 10.svg')
  })
})

describe('saved templates', () => {
  it('fills in what a saved design lacks and drops what makes no sense', () => {
    const d = normalizeDesign({ shape: { kind: 'star', width: 55 }, holes: 'top', lines: [{ text: 'Hi', height: 9, path: 'arcTop' }], qr: { on: true, place: 'up' }, cut: 'yes' })
    expect(d.shape).toEqual({ kind: 'rounded', width: 55, height: 30, radius: 4 })
    expect(d.holes).toBe('top')
    expect(d.lines).toEqual([
      { text: 'Hi', height: 9, path: 'arcTop' },
      { text: '{second}', height: 3.5, path: 'straight' },
      { text: '', height: 3.5, path: 'straight' }
    ])
    expect(d.qr).toMatchObject({ on: true, place: 'left', content: '{number}' })
    expect(d.cut).toBe(true)
    expect(normalizeDesign(null)).toEqual(TAG_DEFAULTS)
  })

  it('keeps templates through a save and a load, in order of name', () => {
    const base = { design: TAG_DEFAULTS, fontId: 'local:Arial', fontLabel: 'Arial', logo: { name: 'logo.svg', svg: '<svg/>' }, outline: null }
    let list = upsertTemplate([], { ...base, name: 'Pet tag' }, 'a')
    list = upsertTemplate(list, { ...base, name: ' Asset tag ' }, 'b')
    expect(list.map((t) => t.name)).toEqual(['Asset tag', 'Pet tag'])
    expect(parseTemplates(serializeTemplates(list))).toEqual(list)
    // the same name again replaces the design and keeps its id
    const again = upsertTemplate(list, { ...base, name: 'pet TAG', fontLabel: 'Other' }, 'c')
    expect(again).toHaveLength(2)
    expect(again.find((t) => t.id === 'a')).toMatchObject({ name: 'pet TAG', fontLabel: 'Other' })
  })

  it('reads a damaged file as an empty list and drops drawings that are too large', () => {
    expect(parseTemplates(null)).toEqual([])
    expect(parseTemplates('{not json')).toEqual([])
    expect(parseTemplates('{"templates":[{"id":"x"},{"id":"y","name":"Ok"}]}').map((t) => t.name)).toEqual(['Ok'])
    const big = JSON.stringify({ templates: [{ id: 'z', name: 'Big', logo: { name: 'l.svg', svg: 'x'.repeat(MAX_ASSET_CHARS + 1) } }] })
    expect(parseTemplates(big)[0].logo).toBeNull()
  })
})
