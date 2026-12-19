import { describe, expect, it } from 'vitest'
import { NAME_PUZZLE_DEFAULTS, type NameLetter, type NamePuzzleOptions, makeNamePuzzle, nameLetters } from '../src/renderer/src/core/namepuzzle/namePuzzle'
import { type Region, circle, grow, overlap, piecesOf, regionArea, regionBounds, ringContains, subtract } from '../src/renderer/src/core/shape/region'
import { openFont } from '../src/renderer/src/core/text/font'
import { TEST_FONT } from './fixtures/testFont'

const opts = (o: Partial<NamePuzzleOptions> = {}): NamePuzzleOptions => ({ ...NAME_PUZZLE_DEFAULTS, ...o })
const box = (x: number, y: number, w: number, h: number): Region => [
  [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ]
]
/** A block letter 30 wide and 60 tall standing on y = 0, at x. */
const block = (char: string, x: number): NameLetter => ({ char, region: box(x, -60, 30, 60) })
/** An i: a stem and a dot above it. */
const dotted = (x: number): NameLetter => ({ char: 'i', region: [...box(x, -45, 12, 45), ...box(x, -60, 12, 10)] })
/** An O: a ring. */
const ring = (x: number): NameLetter => {
  const outer = circle(x + 25, -30, 30, 0.05)
  const inner = circle(x + 25, -30, 15, 0.05).reverse()
  return { char: 'O', region: [outer, inner] }
}

function onCard(region: Region, p: { x: number; y: number }): boolean {
  let n = 0
  for (const r of region) if (ringContains(r, p)) n++
  return n % 2 === 1
}

describe('name puzzle letters', () => {
  it('reads each letter of a name from a font, capitals the height asked', () => {
    const font = openFont(TEST_FONT)
    const letters = nameLetters(font, 'An na', 50)
    expect(letters.map((l) => l.char)).toEqual(['A', 'n', 'n', 'a'])
    const a = regionBounds(letters[0].region)!
    expect(a.height).toBeCloseTo(50, 1)
    expect(a.y + a.height).toBeCloseTo(0, 1)
  })
})

describe('name puzzle', () => {
  it('sets touching letters into each other by the overlap', () => {
    const p = makeNamePuzzle([block('A', 0), block('B', 100), block('C', 300)], opts({ spacing: 'touching', overlap: 2 }))
    const xs = p.pieces.map((q) => regionBounds(q.shape)!.x)
    expect(xs[0]).toBeCloseTo(0, 1)
    // the second letter starts 2 mm into the first (which gives way), the third 2 mm into the second
    expect(xs[1]).toBeCloseTo(28, 1)
    expect(regionBounds(p.pieces[0].shape)!.width).toBeCloseTo(28, 1)
    expect(regionBounds(p.letters)!.width).toBeCloseTo(86, 1)
    expect(p.warnings.filter((w) => /do not meet|cut in two/.test(w))).toEqual([])
  })

  it('stands letters apart with the gap of board between', () => {
    const p = makeNamePuzzle([block('A', 0), block('B', 0)], opts({ spacing: 'apart', gap: 6 }))
    const [a, b] = p.pieces.map((q) => regionBounds(q.shape)!)
    expect(b.x - (a.x + a.width)).toBeCloseTo(6, 1)
  })

  it('cuts the pieces smaller by the fit and the pocket to the letters, both for the kerf', () => {
    const o = opts({ spacing: 'apart', gap: 10, kerf: 0.2, fit: 0.3, lift: 'none' })
    const p = makeNamePuzzle([block('A', 0)], o)
    const cut = regionBounds(p.pieces[0].cut)!
    expect(cut.width).toBeCloseTo(30 + 2 * (0.1 - 0.3), 2)
    const pocket = regionBounds(p.pocket)!
    expect(pocket.width).toBeCloseTo(30 - 0.2, 2)
  })

  it('joins the dot of an i to its stem, or leaves it out', () => {
    const joined = makeNamePuzzle([dotted(0)], opts({ loose: 'join', bridge: 4 }))
    expect(piecesOf(joined.pieces[0].shape)).toHaveLength(1)
    expect(regionBounds(joined.pieces[0].shape)!.y).toBeCloseTo(-60, 1)
    expect(joined.warnings.join(' ')).toMatch(/Joined the loose parts of i/)
    const dropped = makeNamePuzzle([dotted(0)], opts({ loose: 'drop' }))
    expect(regionBounds(dropped.pieces[0].shape)!.y).toBeCloseTo(-45, 1)
    expect(dropped.warnings.join(' ')).toMatch(/Left out/)
  })

  it('keeps the middle of an O in the pocket as board', () => {
    const p = makeNamePuzzle([ring(0)], opts({ lift: 'none' }))
    // the middle is not part of the pocket: it is a piece of the board glued to the base
    expect(onCard(p.pocket, { x: 25, y: -30 })).toBe(false)
    expect(onCard(p.pocket, { x: 25, y: -52 })).toBe(true)
  })

  it('cuts a finger notch into the board below each letter, clear of the board edge', () => {
    const p = makeNamePuzzle([block('A', 0), block('B', 0)], opts({ spacing: 'apart', gap: 8, lift: 'notches', notch: 8, margin: 20 }))
    const a = regionBounds(p.pieces[0].shape)!
    // just below the first letter's bottom: notch
    expect(onCard(p.pocket, { x: a.x + a.width / 2, y: 3 })).toBe(true)
    // the notch stays inside the board
    expect(regionArea(subtract(p.pocket, p.board))).toBeLessThan(1e-6)
  })

  it('marks where knobs go, with room round them', () => {
    const p = makeNamePuzzle([block('A', 0)], opts({ lift: 'knobs', knob: 12 }))
    const k = p.pieces[0].knob!
    expect(k).not.toBeNull()
    expect(regionArea(subtract([circle(k.x, k.y, 6, 0.05)], p.pieces[0].shape))).toBeLessThan(0.01)
    const thin = makeNamePuzzle([{ char: 'l', region: box(0, -60, 8, 60) }], opts({ lift: 'knobs', knob: 12 }))
    expect(thin.warnings.join(' ')).toMatch(/no room for a 12 mm knob/)
  })

  it('makes the board a rectangle round the name, or the name grown', () => {
    const rect = makeNamePuzzle([block('A', 0), block('B', 0)], opts({ board: 'rectangle', margin: 15, overlap: 2 }))
    const r = regionBounds(rect.board)!
    expect(r.width).toBeCloseTo(58 + 30, 1)
    expect(r.height).toBeCloseTo(60 + 30, 1)
    const shaped = makeNamePuzzle([block('A', 0), dotted(0)], opts({ board: 'shaped', margin: 10 }))
    // the board covers every letter with room
    expect(regionArea(subtract(grow(shaped.letters, 9), shaped.board))).toBeLessThan(1)
    expect(regionArea(shaped.board)).toBeLessThan(regionArea(rect.board) * 2)
  })

  it('warns about a letter too thin to hold', () => {
    const thin = makeNamePuzzle([{ char: 'l', region: box(0, -60, 3, 60) }], opts({ thinnest: 4, lift: 'none' }))
    expect(thin.warnings.join(' ')).toMatch(/thinner than 4 mm/)
    const ok = makeNamePuzzle([block('A', 0)], opts({ thinnest: 4 }))
    expect(ok.warnings.join(' ')).not.toMatch(/thinner/)
  })

  it('keeps the pieces from overlapping one another', () => {
    const p = makeNamePuzzle([block('A', 0), ring(0), block('C', 0)], opts({ spacing: 'touching', overlap: 3 }))
    for (let i = 0; i < p.pieces.length; i++)
      for (let j = i + 1; j < p.pieces.length; j++) expect(regionArea(overlap(p.pieces[i].cut, p.pieces[j].cut))).toBeLessThan(1e-6)
  })

  it('refuses an empty name', () => {
    expect(() => makeNamePuzzle([], opts())).toThrow(/Type a name/)
  })
})
