import { describe, expect, it } from 'vitest'
import { cutStyle, engraveStyle, guideStyle, scoreStyle } from '../src/renderer/src/core/svg/laser'
import { ellipsePath, rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatDoc, FlatNode } from '../src/renderer/src/core/svg/types'
import {
  BLANK_DRAFT,
  type Money,
  type PriceList,
  type QuoteDraft,
  RATE_DEFAULTS,
  STEP_DEFAULTS,
  type SheetDetails,
  correction,
  describeDuration,
  formatDuration,
  formatMoney,
  learn,
  measureArtwork,
  parseDuration,
  parseLadder,
  parsePrices,
  parseQuotes,
  priceLadder,
  priceQuote,
  putMaterial,
  putQuote,
  quoteName,
  quoteSheetHtml,
  quoteText,
  rawSeconds,
  readDraft,
  roundMoney,
  runSeconds,
  sameDraft,
  serializePrices,
  serializeQuotes,
  sheetFit,
  smallestAmount
} from '../src/renderer/src/core/quote'

const AUD: Money = { currency: 'AUD', taxName: 'GST', taxRate: 10 }
const NO_TAX: Money = { currency: 'AUD', taxName: 'GST', taxRate: 0 }

const PRICES: PriceList = {
  materials: [
    { id: 'ply', name: 'Birch plywood 3 mm', kind: 'sheet', price: 12, width: 600, height: 300 },
    { id: 'slate', name: 'Slate coaster', kind: 'piece', price: 2.5, width: 0, height: 0 }
  ],
  rates: { machine: 30, labour: 40, minimum: 0, markup: 50, roundTo: 0 },
  timing: []
}

function draft(patch: Partial<QuoteDraft> = {}): QuoteDraft {
  return { ...BLANK_DRAFT, markup: 50, ...patch }
}

function doc(children: FlatNode[], mm: { width: number; height: number } | null = { width: 100, height: 100 }): FlatDoc {
  return { artboard: { x: 0, y: 0, width: 100, height: 100 }, physicalMm: mm, root: { type: 'group', children }, diagnostics: [] }
}

describe('times as they are typed', () => {
  it('reads clocks, minutes and words', () => {
    expect(parseDuration('12:30')).toBe(750)
    expect(parseDuration('1:02:30')).toBe(3750)
    expect(parseDuration('12.5')).toBe(750)
    expect(parseDuration('12,5')).toBe(750)
    expect(parseDuration('1h 5m')).toBe(3900)
    expect(parseDuration('12 min 30 s')).toBe(750)
    expect(parseDuration('45s')).toBe(45)
    expect(parseDuration('2 hours')).toBe(7200)
  })

  it('refuses what is not a time', () => {
    for (const text of ['', 'soon', '1:75', '1:2:3:4', '-5', '12 parsecs']) expect(parseDuration(text)).toBeNull()
  })

  it('writes a time back as a clock that reads the same', () => {
    expect(formatDuration(750)).toBe('12:30')
    expect(formatDuration(3750)).toBe('1:02:30')
    expect(formatDuration(5)).toBe('0:05')
    for (const s of [0, 59, 60, 3599, 3600, 86399]) expect(parseDuration(formatDuration(s))).toBe(s)
  })

  it('says a time in words', () => {
    expect(describeDuration(45)).toBe('45 s')
    expect(describeDuration(150)).toBe('2 min 30 s')
    expect(describeDuration(1800)).toBe('30 min')
    expect(describeDuration(3900)).toBe('1 h 5 min')
    expect(describeDuration(7200)).toBe('2 h')
  })
})

describe('money', () => {
  it('knows the smallest amount of a currency', () => {
    expect(smallestAmount('AUD')).toBe(0.01)
    expect(smallestAmount('JPY')).toBe(1)
    expect(smallestAmount('nonsense')).toBe(0.01)
  })

  it('rounds to a step without dust', () => {
    expect(roundMoney(23.12, 0.5)).toBe(23)
    expect(roundMoney(23.26, 0.5)).toBe(23.5)
    expect(roundMoney(0.1 + 0.2, 0.01)).toBe(0.3)
    expect(roundMoney(21, 5, true)).toBe(25)
    expect(roundMoney(20, 5, true)).toBe(20)
    expect(roundMoney(1.005, 0.01)).toBe(1.01)
  })

  it('writes an amount in its currency', () => {
    expect(formatMoney(1234.5, 'AUD', 'en-AU')).toBe('$1,234.50')
    expect(formatMoney(12, 'EUR', 'en-AU')).toContain('12.00')
    expect(formatMoney(12, 'nonsense')).toBe('nonsense 12.00')
  })
})

describe('material', () => {
  it('counts the pieces a sheet gives, either way round', () => {
    expect(sheetFit(600, 300, 100, 100)).toBe(18)
    expect(sheetFit(600, 300, 290, 190)).toBe(3)
    expect(sheetFit(600, 300, 300, 200)).toBe(3)
    expect(sheetFit(600, 300, 301, 301)).toBe(0)
    expect(sheetFit(600, 300, 0, 10)).toBe(0)
  })

  it('charges a sheet by the share that is used', () => {
    const q = priceQuote(draft({ quantity: 6, materials: [{ id: 'a', materialId: 'ply', name: '', width: 100, height: 100, count: 1 }] }), PRICES, NO_TAX)
    // 10 000 of 180 000 square millimetres of a 12.00 sheet, six times
    expect(q.cost).toBeCloseTo(4, 9)
    expect(q.lines[0].detail).toBe('5.6 % of a sheet for each item')
    expect(q.problems).toEqual([])
  })

  it('charges whole sheets when asked', () => {
    const line = { id: 'a', materialId: 'ply', name: '', width: 100, height: 100, count: 1 }
    const q = priceQuote(draft({ quantity: 19, wholeSheets: true, materials: [line] }), PRICES, NO_TAX)
    expect(q.cost).toBe(24)
    expect(q.lines[0].detail).toBe('2 sheets, 18 from each')
    expect(priceQuote(draft({ quantity: 18, wholeSheets: true, materials: [line] }), PRICES, NO_TAX).cost).toBe(12)
  })

  it('pays for spoiled items too', () => {
    const line = { id: 'a', materialId: 'slate', name: '', width: 0, height: 0, count: 1 }
    expect(priceQuote(draft({ quantity: 20, materials: [line] }), PRICES, NO_TAX).cost).toBeCloseTo(50, 9)
    expect(priceQuote(draft({ quantity: 20, waste: 10, materials: [line] }), PRICES, NO_TAX).cost).toBeCloseTo(55, 9)
    // 18 fit a sheet; 18 items and one in ten spoiled start a second sheet
    const sheet = { id: 'b', materialId: 'ply', name: '', width: 100, height: 100, count: 1 }
    expect(priceQuote(draft({ quantity: 18, waste: 10, wholeSheets: true, materials: [sheet] }), PRICES, NO_TAX).cost).toBe(24)
  })

  it('says what is wrong with a material line', () => {
    const q = (line: Partial<QuoteDraft['materials'][number]>): string[] =>
      priceQuote(draft({ materials: [{ id: 'a', materialId: 'ply', name: 'Old oak', width: 100, height: 100, count: 1, ...line }] }), PRICES, NO_TAX).problems
    expect(q({ materialId: '' })[0]).toMatch(/Choose a material/)
    expect(q({ materialId: 'gone' })[0]).toBe('"Old oak" is no longer in the price list.')
    expect(q({ width: 0 })[0]).toMatch(/how much of a sheet/)
    expect(q({ width: 700, height: 400 })[0]).toMatch(/larger than a sheet/)
    expect(q({ materialId: 'slate', count: 0 })[0]).toMatch(/how many/)
  })
})

describe('the price', () => {
  const full = draft({
    quantity: 20,
    perRun: 4,
    runSeconds: 1200,
    setupMinutes: 30,
    handlingMinutes: 3,
    materials: [{ id: 'a', materialId: 'slate', name: '', width: 0, height: 0, count: 1 }],
    extras: [
      { id: 'x', label: 'Gift box', amount: 1.2, per: 'item' },
      { id: 'y', label: 'Courier', amount: 15, per: 'job' },
      { id: 'z', label: 'Nothing', amount: 0, per: 'job' }
    ]
  })

  it('adds up material, machine time, labour and the rest', () => {
    const q = priceQuote(full, PRICES, NO_TAX)
    expect(q.lines.map((l) => [l.label, +l.amount.toFixed(2)])).toEqual([
      ['Slate coaster', 50],
      // five minutes each, 100 minutes at 30 an hour
      ['Machine time', 50],
      // 30 minutes once and 3 minutes each, 90 minutes at 40 an hour
      ['Your time', 60],
      ['Gift box', 24],
      ['Courier', 15]
    ])
    expect(q.secondsEach).toBe(300)
    expect(q.secondsBatch).toBe(6000)
    expect(q.lines[1].detail).toBe('1 h 40 min')
    expect(q.cost).toBeCloseTo(199, 9)
  })

  it('puts the markup on top and keeps item price times quantity equal to the total', () => {
    const q = priceQuote(full, PRICES, NO_TAX)
    // 199 and half as much again is 298.50, 14.925 each: 14.93 to the cent
    expect(q.each).toBe(14.93)
    expect(q.total).toBe(298.6)
    expect(q.tax).toBe(0)
    expect(q.net).toBe(298.6)
    expect(q.profit).toBeCloseTo(99.6, 9)
  })

  it('reads the same number as a margin of the price', () => {
    const q = priceQuote({ ...full, markupKind: 'margin', markup: 50 }, PRICES, NO_TAX)
    // half of the price is profit: the price is twice the cost
    expect(q.total).toBeCloseTo(398, 9)
    expect(q.profit / q.net).toBeCloseTo(0.5, 3)
  })

  it('rounds the price the customer is told, tax included', () => {
    const q = priceQuote(full, { ...PRICES, rates: { ...PRICES.rates, roundTo: 0.5 } }, AUD)
    // 14.925 before tax is 16.4175 with it: 16.50 to the half dollar
    expect(q.each).toBe(16.5)
    expect(q.total).toBe(330)
    expect(q.net).toBe(300)
    expect(q.tax).toBe(30)
    expect(q.net + q.tax).toBe(q.total)
  })

  it('raises a small job to the least a job is priced at, and rounds that up', () => {
    const small = draft({ quantity: 3, runSeconds: 600 })
    const prices = { ...PRICES, rates: { ...PRICES.rates, minimum: 25 } }
    const q = priceQuote(small, prices, NO_TAX)
    // ten minutes each is 15.00 of machine time, 22.50 with the markup: under the minimum
    expect(q.minimumUsed).toBe(true)
    expect(q.each).toBe(8.34)
    expect(q.total).toBeGreaterThanOrEqual(25)
    expect(priceQuote(draft({ quantity: 10, runSeconds: 600 }), prices, NO_TAX).minimumUsed).toBe(false)
    // a quote with nothing in it stays at nothing
    expect(priceQuote(draft(), prices, NO_TAX).total).toBe(0)
  })

  it('prices other quantities with the set-up shared out', () => {
    const ladder = priceLadder({ ...full, ladder: '50, 10, 20, 10' }, PRICES, NO_TAX)
    expect(ladder.map((q) => q.quantity)).toEqual([10, 50])
    const twenty = priceQuote(full, PRICES, NO_TAX)
    expect(ladder[0].each).toBeGreaterThan(twenty.each)
    expect(ladder[1].each).toBeLessThan(twenty.each)
    expect(parseLadder('5; 5 x 12 0 1000000 7')).toEqual([5, 7, 12])
    expect(parseLadder('1 2 3 4 5 6 7 8 9 10')).toHaveLength(8)
  })

  it('treats nonsense numbers as nothing', () => {
    const q = priceQuote(draft({ quantity: Number.NaN, perRun: 0, runSeconds: -5, setupMinutes: Number.NaN, waste: -3 }), PRICES, AUD)
    expect(q.quantity).toBe(1)
    expect(q.total).toBe(0)
    expect(Number.isFinite(q.each)).toBe(true)
  })
})

describe('machine time from artwork', () => {
  it('measures lines by their length and sorts them by colour', () => {
    const m = measureArtwork(
      doc([
        { type: 'path', subpaths: rectPath(10, 10, 60, 40), style: cutStyle() },
        { type: 'path', subpaths: ellipsePath(50, 50, 10, 10), style: scoreStyle() },
        { type: 'path', subpaths: rectPath(0, 0, 100, 100), style: guideStyle() }
      ]),
      'coaster.svg'
    )
    const by = Object.fromEntries(m.layers.map((l) => [l.job, l]))
    expect(by.cut.length).toBeCloseTo(200, 6)
    expect(by.score.length).toBeCloseTo(2 * Math.PI * 10, 1)
    expect(by.ignore.length).toBeCloseTo(400, 6)
    expect(m.layers.every((l) => l.kind === 'line' && l.swept === 0)).toBe(true)
    expect(m.width).toBeCloseTo(100, 6)
    expect(m.name).toBe('coaster.svg')
  })

  it('measures a fill by what the head sweeps: each row from its first ink to its last', () => {
    const square = measureArtwork(doc([{ type: 'path', subpaths: rectPath(10, 10, 60, 40), style: engraveStyle() }]), 'a')
    expect(square.layers).toHaveLength(1)
    expect(square.layers[0].job).toBe('engrave')
    expect(square.layers[0].swept).toBeCloseTo(2400, 0)
    // two small squares far apart on the same rows: the head crosses the gap between them on every row
    const apart = measureArtwork(
      doc([
        { type: 'path', subpaths: rectPath(0, 0, 10, 10), style: engraveStyle() },
        { type: 'path', subpaths: rectPath(90, 0, 10, 10), style: engraveStyle() }
      ]),
      'b'
    )
    expect(apart.layers[0].swept).toBeCloseTo(1000, 0)
    // one above the other: no gap to cross
    const stacked = measureArtwork(
      doc([
        { type: 'path', subpaths: rectPath(0, 0, 10, 10), style: engraveStyle() },
        { type: 'path', subpaths: rectPath(0, 90, 10, 10), style: engraveStyle() }
      ]),
      'c'
    )
    expect(stacked.layers[0].swept).toBeCloseTo(200, 0)
    const disc = measureArtwork(doc([{ type: 'path', subpaths: ellipsePath(50, 50, 20, 20), style: engraveStyle() }]), 'd')
    expect(disc.layers[0].swept).toBeCloseTo(Math.PI * 400, -1)
  })

  it('measures at the real size of the file', () => {
    const shape: FlatNode[] = [{ type: 'path', subpaths: rectPath(0, 0, 100, 100), style: cutStyle() }]
    expect(measureArtwork(doc(shape, { width: 50, height: 50 }), 'a').layers[0].length).toBeCloseTo(200, 6)
    // no size in the file: 96 units to the inch
    expect(measureArtwork(doc(shape, null), 'a').layers[0].length).toBeCloseTo((400 * 25.4) / 96, 6)
  })

  it('counts a picture as its whole box and a shape with both fill and line as both', () => {
    const m = measureArtwork(
      doc([
        { type: 'image', href: 'data:,', matrix: [40, 0, 0, 20, 5, 5], opacity: 1 },
        { type: 'path', subpaths: rectPath(0, 50, 20, 20), style: { ...engraveStyle(), stroke: '#F00', strokeWidth: 0.1 } }
      ]),
      'a'
    )
    expect(m.layers.map((l) => [l.kind, l.job])).toEqual([
      ['fill', 'engrave'],
      ['image', 'engrave'],
      ['line', 'cut']
    ])
    expect(m.layers[1].swept).toBeCloseTo(800, 0)
    expect(m.layers[2].color).toBe('#ff0000')
  })

  it('turns the measures into time', () => {
    const m = measureArtwork(
      doc([
        { type: 'path', subpaths: rectPath(0, 0, 50, 40), style: engraveStyle() },
        { type: 'path', subpaths: rectPath(0, 0, 60, 40), style: cutStyle() },
        { type: 'path', subpaths: rectPath(0, 50, 30, 20), style: scoreStyle() }
      ]),
      'a'
    )
    const t = rawSeconds(m, { engrave: { speed: 200, linesPerCm: 100, passes: 1 }, score: { speed: 100, passes: 1 }, cut: { speed: 8, passes: 2 } })
    // 2000 square millimetres at ten lines to the millimetre is 20 metres of rows
    expect(t.engrave).toBeCloseTo(100, 0)
    expect(t.score).toBeCloseTo(1, 6)
    expect(t.cut).toBeCloseTo(50, 6)
    expect(t.total).toBeCloseTo(t.engrave + t.score + t.cut, 9)
    const ignored = { ...m, layers: m.layers.map((l) => ({ ...l, job: 'ignore' as const })) }
    expect(rawSeconds(ignored, STEP_DEFAULTS).total).toBe(0)
  })

  it('learns from jobs that were timed', () => {
    expect(correction([])).toBe(1)
    let samples = learn([], 100, 150)
    expect(correction(samples)).toBeCloseTo(1.5, 9)
    samples = learn(samples, 300, 330)
    // by the time spent, not job by job: 480 seconds for an estimated 400
    expect(correction(samples)).toBeCloseTo(1.2, 9)
    expect(learn(samples, 0, 50)).toBe(samples)
    expect(learn(samples, 50, Number.NaN)).toBe(samples)
    for (let k = 0; k < 20; k++) samples = learn(samples, 100, 200)
    expect(samples).toHaveLength(8)
    expect(correction(samples)).toBeCloseTo(2, 9)
    expect(correction([{ raw: 1, actual: 1000 }])).toBe(10)
  })

  it('uses the corrected estimate as the time of a run', () => {
    const artwork = measureArtwork(doc([{ type: 'path', subpaths: rectPath(0, 0, 60, 40), style: cutStyle() }]), 'a')
    const d = draft({ timeSource: 'artwork', artwork, runSeconds: 999 })
    expect(runSeconds(d, PRICES)).toBeCloseTo(25, 6)
    expect(runSeconds(d, { ...PRICES, timing: [{ raw: 100, actual: 140 }] })).toBeCloseTo(35, 6)
    expect(runSeconds({ ...d, timeSource: 'typed' }, PRICES)).toBe(999)
    expect(priceQuote({ ...d, artwork: null }, PRICES, AUD).problems[0]).toMatch(/Open the artwork/)
  })
})

describe('the files', () => {
  it('writes the price list and reads it back', () => {
    const prices: PriceList = { ...PRICES, timing: [{ raw: 100, actual: 130 }] }
    const back = parsePrices(serializePrices(prices))
    expect(back.materials.map((m) => m.name)).toEqual(['Birch plywood 3 mm', 'Slate coaster'])
    expect(back.rates).toEqual(prices.rates)
    expect(back.timing).toEqual(prices.timing)
  })

  it('starts with the first rates when the file is missing or broken', () => {
    for (const text of [null, '', 'not json', '[]', '{"materials": 5}']) {
      const p = parsePrices(text)
      expect(p.materials).toEqual([])
      expect(p.rates).toEqual(RATE_DEFAULTS)
      expect(p.timing).toEqual([])
    }
  })

  it('drops materials that make no sense', () => {
    const p = parsePrices(
      JSON.stringify({
        materials: [
          { id: 'a', name: 'Good sheet', kind: 'sheet', price: 5, width: 300, height: 200 },
          { id: 'a', name: 'Same id again', kind: 'sheet', price: 5, width: 300, height: 200 },
          { id: 'b', name: 'Sheet without a size', kind: 'sheet', price: 5 },
          { id: 'c', name: '  ', kind: 'piece', price: 5 },
          { name: 'No id', kind: 'piece', price: 5 },
          { id: 'd', name: 'Blank', kind: 'piece', price: -4 }
        ],
        rates: { machine: 'lots', labour: 55 }
      })
    )
    expect(p.materials.map((m) => [m.id, m.price])).toEqual([
      ['d', 0],
      ['a', 5]
    ])
    expect(p.rates.machine).toBe(RATE_DEFAULTS.machine)
    expect(p.rates.labour).toBe(55)
  })

  it('adds and changes materials, sorted by name', () => {
    let list = putMaterial(PRICES.materials, { id: 'acr', name: ' Acrylic 3 mm ', kind: 'sheet', price: 20, width: 600, height: 400 })
    expect(list.map((m) => m.name)).toEqual(['Acrylic 3 mm', 'Birch plywood 3 mm', 'Slate coaster'])
    list = putMaterial(list, { ...list[0], price: 22 })
    expect(list).toHaveLength(3)
    expect(list[0].price).toBe(22)
  })

  it('reads a quote back as it was written, and a damaged one as far as it makes sense', () => {
    const d = draft({
      title: 'Coasters',
      quantity: 12,
      materials: [{ id: 'a', materialId: 'slate', name: 'Slate coaster', width: 0, height: 0, count: 1 }],
      extras: [{ id: 'x', label: 'Box', amount: 1, per: 'job' }],
      timeSource: 'artwork',
      artwork: { name: 'a.svg', width: 90, height: 90, layers: [{ color: '#000000', kind: 'fill', length: 0, swept: 500, job: 'engrave' }] }
    })
    expect(readDraft(JSON.parse(JSON.stringify(d)))).toEqual(d)
    const odd = readDraft({ quantity: 2.6, perRun: 'four', markupKind: 'guess', artwork: { layers: [{ kind: 'line', color: 'red', job: 'engrave', length: 10 }, { kind: 'sound' }] } })
    expect(odd.quantity).toBe(3)
    expect(odd.perRun).toBe(1)
    expect(odd.markupKind).toBe('markup')
    // a line cannot be engraved: it is cut, as red lines are
    expect(odd.artwork?.layers).toEqual([{ color: '#ff0000', kind: 'line', length: 10, swept: 0, job: 'cut' }])
    expect(readDraft(null)).toEqual(BLANK_DRAFT)
  })

  it('tells whether two quotes say the same, however they are written down', () => {
    const d = draft({ title: 'Coasters', quantity: 12 })
    expect(sameDraft(d, JSON.parse(JSON.stringify(d)))).toBe(true)
    // the same quote with its fields in another order, as an older file may have them
    const { title, ...rest } = d
    expect(sameDraft(d, { ...rest, title })).toBe(true)
    expect(sameDraft(d, { ...d, quantity: 13 })).toBe(false)
    expect(sameDraft(d, { ...d, steps: { ...d.steps, cut: { speed: 9, passes: 1 } } })).toBe(false)
  })

  it('keeps saved quotes, the one changed last first', () => {
    const one = { id: '1', draft: draft({ title: 'One' }), total: 10, each: 10, currency: 'AUD', created: '2026-12-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z' }
    const two = { ...one, id: '2', draft: draft({ title: 'Two' }), updated: '2026-12-05T00:00:00.000Z' }
    let quotes = putQuote(putQuote([], one), two)
    expect(quotes.map((q) => q.id)).toEqual(['2', '1'])
    quotes = putQuote(quotes, { ...one, total: 12, updated: '2026-12-09T00:00:00.000Z' })
    expect(quotes.map((q) => [q.id, q.total])).toEqual([
      ['1', 12],
      ['2', 10]
    ])
    expect(parseQuotes(serializeQuotes(quotes))).toEqual(quotes)
    expect(parseQuotes('{"quotes":[{"draft":{}},{"id":"3"}]}').map((q) => q.id)).toEqual(['3'])
    expect(parseQuotes('nonsense')).toEqual([])
  })

  it('names a quote by what is known of it', () => {
    expect(quoteName(draft({ reference: 'Q-14', title: 'Coasters', customer: 'Anna' }))).toBe('Q-14 · Coasters · Anna')
    expect(quoteName(draft({ title: ' Coasters ' }))).toBe('Coasters')
    expect(quoteName(draft())).toBe('Quote without a name')
  })
})

describe('the sheet for the customer', () => {
  const d = draft({
    title: 'Engraved slate coasters <set>',
    customer: 'Anna & Řehoř',
    reference: 'Q-14',
    notes: 'Ready in a week.\n\n  Pick-up or post. ',
    quantity: 20,
    runSeconds: 300,
    ladder: '10, 50',
    materials: [{ id: 'a', materialId: 'slate', name: '', width: 0, height: 0, count: 1 }]
  })
  const sheet: SheetDetails = {
    business: 'Harbour Engraving',
    contact: 'Sydney\nhello@example.com',
    validDays: 30,
    footer: 'To go ahead, reply to this quote.',
    date: new Date(2026, 11, 18),
    paper: 'A4',
    locale: 'en-AU'
  }
  const quote = priceQuote(d, PRICES, AUD)
  const ladder = priceLadder(d, PRICES, AUD)
  const html = quoteSheetHtml(d, quote, ladder, AUD, sheet)
  const text = quoteText(d, quote, ladder, AUD, sheet)

  it('tells the customer what, how many and how much', () => {
    expect(html).toContain('Engraved slate coasters &lt;set&gt;')
    expect(html).toContain('Anna &amp; Řehoř')
    expect(html).toContain('No. Q-14')
    expect(html).toContain('18 December 2026')
    expect(html).toContain('Valid until 17 January 2027')
    expect(html).toContain(formatMoney(quote.total, 'AUD', 'en-AU'))
    expect(html).toContain('GST 10 %')
    expect(html).toContain('<p>Pick-up or post.</p>')
    expect(html).toContain('size:A4')
    expect(html).toContain('Other quantities')
  })

  it('keeps the costs to itself and holds nothing that runs', () => {
    expect(html).not.toMatch(/Machine time|Your time|profit|markup/i)
    expect(html).not.toMatch(/<script|javascript:|onload=|<img|<link|https?:/i)
    expect(html).toContain("default-src 'none'")
    // what the customer typed cannot open a tag
    expect(html).not.toContain('<set>')
  })

  it('leaves out what is not known', () => {
    const bare = quoteSheetHtml(draft({ quantity: 1, runSeconds: 600 }), priceQuote(draft({ quantity: 1, runSeconds: 600 }), PRICES, NO_TAX), [], NO_TAX, {
      ...sheet,
      business: '',
      contact: '',
      validDays: 0,
      footer: '',
      paper: 'Letter'
    })
    expect(bare).toContain('Laser work')
    expect(bare).toContain('size:Letter')
    expect(bare).not.toMatch(/Valid until|GST|No\. |class="for"|Notes|Other quantities|class="foot"/)
  })

  it('says the same in plain text', () => {
    const lines = text.split('\n')
    expect(lines[0]).toBe('Quote Q-14, 18 December 2026')
    expect(lines[1]).toBe('For Anna & Řehoř')
    expect(text).toContain(`20 at ${formatMoney(quote.each, 'AUD', 'en-AU')} each: ${formatMoney(quote.total, 'AUD', 'en-AU')}`)
    expect(text).toContain(`The price includes GST 10 %: ${formatMoney(quote.tax, 'AUD', 'en-AU')}`)
    expect(text).toContain('This price holds until 17 January 2027.')
    expect(text).toContain('Harbour Engraving')
    expect(text).not.toMatch(/Machine time|Your time/)
  })
})
