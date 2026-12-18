import { describe, expect, it } from 'vitest'
import { type Subpath, emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { openFont } from '../src/renderer/src/core/text/font'
import { base64ToBytes, bytesToBase64, defaultFont, parseFontLibrary, serializeFontLibrary, sortFonts } from '../src/renderer/src/core/text/library'
import { type NameStyle, fileNames, fitName, listFromCsv, parseNames, placeName, summarize } from '../src/renderer/src/core/text/names'
import type { FlatPath } from '../src/renderer/src/core/svg/types'
import { TEST_FONT } from './fixtures/testFont'

// A font made for these tests by scripts/make-test-font.py: every letter is a block.
// Capitals are 0.7 em tall and 0.5 em wide in a 0.6 em cell; A V is kerned by -0.1 em; f i is a ligature.
const font = openFont(TEST_FONT)

function boxOf(subpaths: Subpath[]): { minX: number; minY: number; maxX: number; maxY: number } {
  return extendBox(emptyBox(), subpaths)
}

const DESIGN = { width: 100, height: 60 }
const STYLE: NameStyle = { capHeight: 7, second: '', secondHeight: 3.5, dx: 0, dy: 0, maxWidth: 0, rule: 'shrink' }

describe('reading a font', () => {
  it('reads the names and the capital height', () => {
    expect(font).toMatchObject({ family: 'Engraving Test', style: 'Blocks', postscriptName: 'EngravingTest-Blocks' })
    expect(font.capHeight).toBeCloseTo(0.7, 9)
  })

  it('turns text into outlines in ems, the baseline at zero and y running down', () => {
    const run = font.run('H')
    expect(run.advance).toBeCloseTo(0.6, 9)
    expect(run.subpaths).toHaveLength(1)
    const b = boxOf(run.subpaths)
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(9) + 0)).toEqual([0, -0.7, 0.5, 0])
    // a letter that hangs below the line reaches below zero
    expect(boxOf(font.run('g').subpaths).maxY).toBeCloseTo(0.2, 9)
  })

  it('applies kerning and ligatures', () => {
    expect(font.run('VA').advance).toBeCloseTo(1.2, 9)
    expect(font.run('AV').advance).toBeCloseTo(1.1, 9)
    // f and i become one shape
    expect(font.run('fi').subpaths).toHaveLength(1)
    expect(font.run('fi').advance).toBeCloseTo(0.45, 9)
  })

  it('says which characters it has no shape for', () => {
    expect(font.missing('Hana fig')).toEqual([])
    expect(font.missing('Zoë Zaz')).toEqual(['Z', 'o', 'ë', 'z'])
  })

  it('refuses a file that is not a font', () => {
    expect(() => openFont(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toThrow(/could not be read as a font/)
  })
})

describe('the list of names', () => {
  it('takes one name per line, with an optional second line after a tab or a bar', () => {
    expect(parseNames('Anna\n\n  Ben  \r\nCara | Maid of honour\nDan\tBest man\n')).toEqual([
      { name: 'Anna', second: '' },
      { name: 'Ben', second: '' },
      { name: 'Cara', second: 'Maid of honour' },
      { name: 'Dan', second: 'Best man' }
    ])
    expect(parseNames(' \n\t\n| only a second line')).toEqual([])
  })

  it('reads a spreadsheet saved as CSV: first column the name, second its second line', () => {
    expect(parseNames(listFromCsv('\uFEFFAnna,Bridesmaid\r\n"Smith, John",\nCara\n,skipped\n'))).toEqual([
      { name: 'Anna', second: 'Bridesmaid' },
      { name: 'Smith, John', second: '' },
      { name: 'Cara', second: '' }
    ])
    // semicolons, as spreadsheets write them in much of Europe
    expect(parseNames(listFromCsv('Jiří;2026\nZoë "Zed" Ng;'))).toEqual([
      { name: 'Jiří', second: '2026' },
      { name: 'Zoë "Zed" Ng', second: '' }
    ])
  })

  it('makes a safe, different file name for every row', () => {
    const rows = parseNames('Anna\nanna\nA/B: "C"?\nCON\n...\nAnna')
    expect(fileNames(rows)).toEqual(['Anna', 'anna (2)', 'A_B_ _C__', '_CON', 'name', 'Anna (3)'])
  })
})

describe('placing a name', () => {
  it('sets capitals at the height asked for, in the middle of the design', () => {
    const placed = placeName(font, { name: 'HAH', second: '' }, STYLE, DESIGN)
    const path = placed.group.children[0] as FlatPath
    const b = boxOf(path.subpaths)
    // three 5 mm blocks in 6 mm cells: 17 mm of ink
    expect(b.maxX - b.minX).toBeCloseTo(17, 1)
    expect(b.maxY - b.minY).toBeCloseTo(7, 1)
    expect((b.minX + b.maxX) / 2).toBeCloseTo(50, 1)
    expect((b.minY + b.maxY) / 2).toBeCloseTo(30, 1)
    expect(placed).toMatchObject({ scale: 1, tooWide: false, outside: false, missing: [] })
    expect(placed.width).toBeCloseTo(17, 6)
    expect(path.style.fill).toBe('#000000')
  })

  it('moves with the offsets: right and down are positive', () => {
    const b = boxOf((placeName(font, { name: 'H', second: '' }, { ...STYLE, dx: 10, dy: -5 }, DESIGN).group.children[0] as FlatPath).subpaths)
    expect((b.minX + b.maxX) / 2).toBeCloseTo(60, 1)
    expect((b.minY + b.maxY) / 2).toBeCloseTo(25, 1)
  })

  it('welds overlapping parts into one outline', () => {
    // the test font's O is two blocks that overlap
    expect(font.run('O').subpaths).toHaveLength(2)
    const path = placeName(font, { name: 'O', second: '' }, STYLE, DESIGN).group.children[0] as FlatPath
    expect(path.subpaths).toHaveLength(1)
    const b = boxOf(path.subpaths)
    expect(b.maxX - b.minX).toBeCloseTo(6, 1)
  })

  it('shrinks a long name to the widest allowed, keeping it centred', () => {
    const style = { ...STYLE, maxWidth: 20 }
    const long = placeName(font, { name: 'HAHAHAHA', second: '' }, style, DESIGN)
    // 8 cells of 6 mm less the last gap: 47 mm, shrunk to 20
    expect(long.scale).toBeCloseTo(20 / 47, 6)
    expect(long.width).toBeCloseTo(20, 6)
    const b = boxOf((long.group.children[0] as FlatPath).subpaths)
    expect(b.maxX - b.minX).toBeCloseTo(20, 1)
    expect(b.maxY - b.minY).toBeCloseTo((7 * 20) / 47, 1)
    expect((b.minY + b.maxY) / 2).toBeCloseTo(30, 1)
    expect(placeName(font, { name: 'HA', second: '' }, style, DESIGN).scale).toBe(1)
  })

  it('or keeps the height and says the name runs wider', () => {
    const fit = fitName(font, { name: 'HAHAHAHA', second: '' }, { ...STYLE, maxWidth: 20, rule: 'wider' }, DESIGN)
    expect(fit).toMatchObject({ scale: 1, tooWide: true })
    expect(fit.width).toBeCloseTo(47, 6)
  })

  it('uses the width of the design when no width is given, and notices a name that leaves it', () => {
    const narrow = { width: 30, height: 60 }
    expect(fitName(font, { name: 'HAHAHAHA', second: '' }, STYLE, narrow).width).toBeCloseTo(30, 6)
    expect(fitName(font, { name: 'HAHAHAHA', second: '' }, { ...STYLE, rule: 'wider' }, narrow)).toMatchObject({ tooWide: true, outside: true })
    expect(fitName(font, { name: 'H', second: '' }, { ...STYLE, dy: 28 }, DESIGN).outside).toBe(true)
  })

  it('adds a second line under the name, its own or the one for every name', () => {
    const own = placeName(font, { name: 'HAH', second: 'an' }, { ...STYLE, second: 'fig' }, DESIGN)
    const b = boxOf((own.group.children[0] as FlatPath).subpaths)
    // 7 mm name, a gap of half its height, then a 3.5 mm second line: 14 mm from top to last baseline
    expect(b.minY).toBeCloseTo(30 - 7, 1)
    expect(b.maxY).toBeCloseTo(30 + 7, 1)
    // "an" in 3.5 mm capitals: two 2 mm blocks in 2.5 mm cells, centred under the name
    const lower = (own.group.children[0] as FlatPath).subpaths.filter((sp) => sp.start.y > 31)
    const lb = boxOf(lower)
    expect(lb.maxX - lb.minX).toBeCloseTo(4.5, 1)
    expect((lb.minX + lb.maxX) / 2).toBeCloseTo(50, 1)
    // without its own, the row gets the shared second line: "fig" hangs below the baseline
    const shared = placeName(font, { name: 'HAH', second: '' }, { ...STYLE, second: 'fig' }, DESIGN)
    expect(boxOf((shared.group.children[0] as FlatPath).subpaths).maxY).toBeCloseTo(30 + 7 + 1, 1)
  })

  it('reports characters the font cannot draw', () => {
    expect(fitName(font, { name: 'Zoë', second: '' }, STYLE, DESIGN).missing).toEqual(['Z', 'o', 'ë'])
  })
})

describe('checking a whole list', () => {
  it('counts what was shrunk and collects the problems', () => {
    const rows = parseNames('HA\nHAHAHAHA\nHAHAHAHAHAHA\nZa')
    const s = summarize(font, rows, { ...STYLE, maxWidth: 30 }, DESIGN)
    expect(s).toMatchObject({ count: 4, shrunk: 2, longest: 2, tooWide: [], outside: [] })
    expect(s.smallest).toBeCloseTo(30 / 71, 6)
    expect(s.missing).toEqual([{ char: 'Z', name: 'Za' }])
    const wide = summarize(font, rows, { ...STYLE, maxWidth: 30, rule: 'wider' }, DESIGN)
    expect(wide.shrunk).toBe(0)
    expect(wide.tooWide).toEqual(['HAHAHAHA', 'HAHAHAHAHAHA'])
    expect(summarize(font, [], STYLE, DESIGN)).toMatchObject({ count: 0, longest: -1 })
  })
})

describe('fonts added to the app', () => {
  it('keeps a font file whole through saving and loading', () => {
    const saved = serializeFontLibrary([{ id: 'file:1', fileName: 'blocks.ttf', family: font.family, style: font.style, data: bytesToBase64(TEST_FONT) }])
    const [back] = parseFontLibrary(saved)
    expect(back).toMatchObject({ id: 'file:1', fileName: 'blocks.ttf', family: 'Engraving Test', style: 'Blocks' })
    const again = openFont(base64ToBytes(back.data))
    expect(again.run('AV').advance).toBeCloseTo(1.1, 9)
  })

  it('survives a missing or damaged file', () => {
    expect(parseFontLibrary(null)).toEqual([])
    expect(parseFontLibrary('not json')).toEqual([])
    expect(parseFontLibrary('{"fonts":[{"id":"a"},{"id":"b","data":"AAEC"},{"id":"b","data":"AAEC"},null]}')).toEqual([
      { id: 'b', fileName: '', family: 'Unnamed font', style: 'Regular', data: 'AAEC' }
    ])
  })

  it('carries large files through base64', () => {
    const big = new Uint8Array(200_000).map((_, i) => (i * 31) % 256)
    expect(base64ToBytes(bytesToBase64(big))).toEqual(big)
  })

  it('lists fonts by family with the plain style first, and starts with a common one', () => {
    const fonts = [
      { id: '1', family: 'Zapf', style: 'Regular' },
      { id: '2', family: 'Arial', style: 'Bold' },
      { id: '3', family: 'Arial', style: 'Regular' },
      { id: '4', family: 'Brush', style: 'Italic' }
    ]
    expect(sortFonts(fonts).map((f) => f.id)).toEqual(['3', '2', '4', '1'])
    expect(defaultFont(fonts)?.id).toBe('3')
    expect(defaultFont(fonts.filter((f) => f.family !== 'Arial'))?.id).toBe('4')
    expect(defaultFont([])).toBeNull()
  })
})
