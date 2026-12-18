import { describe, expect, it } from 'vitest'
import { type Pt, type Subpath, cubicsOf, emptyBox, evalCubic, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { encodeQr } from '../src/renderer/src/core/qr/encode'
import { piecesOf, regionArea, regionOf } from '../src/renderer/src/core/shape/region'
import { PAGE_MARGIN, qrInside, waveArt } from '../src/renderer/src/core/soundwave/art'
import { type Clip, clipSeconds, levels, loudest, mixDown, sampleClip } from '../src/renderer/src/core/soundwave/peaks'
import { type WaveOptions, waveShape } from '../src/renderer/src/core/soundwave/shapes'
import { CUT_COLOR, ENGRAVE_COLOR } from '../src/renderer/src/core/svg/laser'
import { rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatGroup, FlatPath } from '../src/renderer/src/core/svg/types'

const boxOf = (subpaths: Subpath[]): { minX: number; minY: number; maxX: number; maxY: number } => extendBox(emptyBox(), subpaths)
const pointsOf = (subpaths: Subpath[], steps = 12): Pt[] => subpaths.flatMap((sp) => cubicsOf(sp).flatMap((c) => Array.from({ length: steps + 1 }, (_, i) => evalCubic(c, i / steps))))
const pieces = (subpaths: Subpath[]): number => piecesOf(regionOf(subpaths)).length
const pathIn = (group: FlatGroup, id: string): FlatPath => {
  const g = group.children.find((c) => c.id === id)
  if (!g || g.type !== 'group' || g.children[0].type !== 'path') throw new Error(`no ${id}`)
  return g.children[0]
}

describe('reading a clip', () => {
  const clip: Clip = { samples: Float32Array.from([0, 0.2, -0.9, 0.1, 0, 0.5, -0.3, 0]), rate: 4 }

  it('knows how long it is', () => {
    expect(clipSeconds(clip)).toBe(2)
    expect(clipSeconds({ samples: new Float32Array(10), rate: 0 })).toBe(0)
  })

  it('mixes channels into one by their average', () => {
    expect(Array.from(mixDown([Float32Array.from([1, 0, 0.5]), Float32Array.from([0, 0, 0.5, 9])]))).toEqual([0.5, 0, 0.5])
    expect(mixDown([]).length).toBe(0)
  })

  it('takes the loudest sample of each slice, either way up', () => {
    expect(loudest(clip, 0, 2, 2).map((v) => +v.toFixed(3))).toEqual([0.9, 0.5])
    expect(loudest(clip, 0, 2, 4).map((v) => +v.toFixed(3))).toEqual([0.2, 0.9, 0.5, 0.3])
    // the same with the times the other way round
    expect(loudest(clip, 2, 0, 2).map((v) => +v.toFixed(3))).toEqual([0.9, 0.5])
  })

  it('reads only the chosen part, and never past the end', () => {
    expect(loudest(clip, 1, 2, 1).map((v) => +v.toFixed(3))).toEqual([0.5])
    expect(loudest(clip, 1.5, 9, 1).map((v) => +v.toFixed(3))).toEqual([0.3])
    expect(loudest(clip, 3, 4, 3)).toEqual([0, 0, 0])
  })

  it('gives every bar a value when there are more bars than samples', () => {
    const many = loudest(clip, 0, 1, 10)
    expect(many).toHaveLength(10)
    expect(many.every((v) => v >= 0)).toBe(true)
    expect(Math.max(...many)).toBeCloseTo(0.9, 5)
  })

  it('makes the loudest bar full height and can lift the quiet ones', () => {
    expect(levels([0.2, 0.4, 0.1])).toEqual([0.5, 1, 0.25])
    const lifted = levels([0.2, 0.4, 0.1], 1)
    expect(lifted[1]).toBe(1)
    expect(lifted[0]).toBeGreaterThan(0.5)
    expect(lifted[2]).toBeGreaterThan(0.25)
    expect(lifted[2]).toBeLessThan(lifted[0])
    expect(levels([0, 0, 0], 0.5)).toEqual([0, 0, 0])
  })

  it('has a sample that looks like a few words with pauses', () => {
    const sample = sampleClip()
    expect(clipSeconds(sample)).toBeCloseTo(3.2, 5)
    const bars = loudest(sample, 0, clipSeconds(sample), 64)
    expect(Math.max(...bars)).toBeLessThanOrEqual(1)
    expect(Math.max(...bars)).toBeGreaterThan(0.5)
    expect(bars.filter((v) => v < 0.01).length).toBeGreaterThan(3)
  })
})

const BARS: WaveOptions = { style: 'bars', width: 100, height: 30, outer: 80, inner: 30, fill: 0.6, round: true, side: 'both', spine: 0, least: 0.5 }

describe('a row of bars', () => {
  const heights = [0.2, 1, 0.5, 0, 0.8]

  it('draws one bar for each value, each in its own place', () => {
    const shape = waveShape(heights, BARS)
    expect(shape.subpaths).toHaveLength(5)
    expect(shape.bar).toBeCloseTo(12, 6)
    expect(shape.gap).toBeCloseTo(8, 6)
    expect(shape.joined).toBe(false)
    const b = boxOf(shape.subpaths)
    expect(b.minX).toBeCloseTo(4, 6)
    expect(b.maxX).toBeCloseTo(96, 6)
    // the loudest bar reaches the top and the bottom
    expect(b.minY).toBeCloseTo(0, 6)
    expect(b.maxY).toBeCloseTo(30, 6)
  })

  it('grows each bar both ways from the middle', () => {
    const shape = waveShape(heights, BARS)
    const third = boxOf([shape.subpaths[2]])
    expect(third.minY).toBeCloseTo(7.5, 6)
    expect(third.maxY).toBeCloseTo(22.5, 6)
  })

  it('still shows silence, as a round dot when the ends are round', () => {
    const shape = waveShape(heights, BARS)
    const quiet = boxOf([shape.subpaths[3]])
    expect(quiet.maxY - quiet.minY).toBeCloseTo(12, 6)
    const square = waveShape(heights, { ...BARS, round: false })
    const flat = boxOf([square.subpaths[3]])
    expect(flat.maxY - flat.minY).toBeCloseTo(0.5, 6)
  })

  it('stands the bars on a base line, flat at the foot', () => {
    const shape = waveShape(heights, { ...BARS, side: 'up', round: true })
    for (const sp of shape.subpaths) expect(boxOf([sp]).maxY).toBeCloseTo(30, 6)
    expect(boxOf([shape.subpaths[1]]).minY).toBeCloseTo(0, 6)
    // the foot is square: the bar's area is its full rectangle less the round top
    const bar = shape.subpaths[1]
    const area = regionArea(regionOf([bar]))
    expect(area).toBeCloseTo(12 * 30 - (12 * 6 - (Math.PI * 6 * 6) / 2), 0)
  })

  it('joins the bars with a strip into one piece for cutting', () => {
    for (const side of ['both', 'up'] as const) {
      const shape = waveShape(heights, { ...BARS, side, spine: 2 })
      expect(shape.joined).toBe(true)
      expect(pieces(shape.subpaths)).toBe(1)
      const b = boxOf(shape.subpaths)
      expect(b.minX).toBeCloseTo(0, 1)
      expect(b.maxX).toBeCloseTo(100, 1)
      expect(b.maxY).toBeCloseTo(30, 1)
    }
  })

  it('refuses sizes that cannot work', () => {
    expect(() => waveShape([1], BARS)).toThrow(/two bars/)
    expect(() => waveShape(heights, { ...BARS, width: 0 })).toThrow(/width/)
    expect(() => waveShape(heights, { ...BARS, spine: 30 })).toThrow(/strip/)
  })
})

describe('an outline', () => {
  const heights = [0.3, 1, 0.1, 0.6, 0.6, 0]
  const OUTLINE: WaveOptions = { ...BARS, style: 'outline', least: 0.4 }

  it('is one closed shape, mirrored about the middle line', () => {
    const shape = waveShape(heights, OUTLINE)
    expect(shape.subpaths).toHaveLength(1)
    expect(shape.joined).toBe(true)
    const b = boxOf(shape.subpaths)
    expect(b.minX).toBeCloseTo(0, 6)
    expect(b.maxX).toBeCloseTo(100, 6)
    expect(b.minY).toBeCloseTo(0, 3)
    expect(b.maxY).toBeCloseTo(30, 3)
    expect(b.minY + b.maxY).toBeCloseTo(30, 6)
    expect(pieces(shape.subpaths)).toBe(1)
  })

  it('never swings past its points or through the middle line', () => {
    const shape = waveShape(heights, OUTLINE)
    const pts = pointsOf(shape.subpaths)
    // nothing above the loudest point or beyond the page
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThan(-1e-9)
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThan(30 + 1e-9)
    // the top half stays above the middle and keeps at least half the least thickness
    const top = pts.filter((p) => p.y < 15)
    const bottom = pts.filter((p) => p.y > 15)
    expect(top.length).toBeGreaterThan(0)
    expect(bottom.length).toBeGreaterThan(0)
    // (the straight line closing the far end crosses it, as it must)
    expect(pts.filter((p) => p.x < 100 - 1e-6).every((p) => Math.abs(p.y - 15) > 0.2 - 1e-6)).toBe(true)
  })

  it('sits on a flat base line when it goes one way', () => {
    const shape = waveShape(heights, { ...OUTLINE, side: 'up' })
    const b = boxOf(shape.subpaths)
    expect(b.maxY).toBeCloseTo(30, 6)
    expect(b.minY).toBeCloseTo(0, 3)
    const pts = pointsOf(shape.subpaths)
    expect(pts.every((p) => p.y <= 30 + 1e-9)).toBe(true)
  })
})

describe('a ring of bars', () => {
  const heights = Array.from({ length: 48 }, (_, i) => (i === 5 ? 1 : 0.3 + 0.2 * Math.sin(i)))
  const RING: WaveOptions = { ...BARS, style: 'ring', side: 'up', outer: 80, inner: 30 }
  const centre = { x: 40, y: 40 }
  const reach = (p: Pt): number => Math.hypot(p.x - centre.x, p.y - centre.y)

  it('stands every bar on the inner circle and reaches the outer one at its loudest', () => {
    const shape = waveShape(heights, RING)
    expect(shape.subpaths).toHaveLength(48)
    expect(shape.width).toBe(80)
    expect(shape.hollow).toBeCloseTo(30, 6)
    const pts = pointsOf(shape.subpaths)
    expect(Math.min(...pts.map(reach))).toBeGreaterThan(15 - 1e-6)
    expect(Math.max(...pts.map(reach))).toBeLessThanOrEqual(40 + 1e-6)
    expect(Math.max(...pts.map(reach))).toBeGreaterThan(39.9)
    // the bars are as wide as their share of the inner circle allows
    expect(shape.bar).toBeCloseTo(((Math.PI * 30) / 48) * 0.6, 6)
  })

  it('starts at the top and goes clockwise', () => {
    const shape = waveShape(heights, RING)
    const first = boxOf([shape.subpaths[0]])
    expect((first.minX + first.maxX) / 2).toBeCloseTo(40, 6)
    expect(first.maxY).toBeLessThan(40)
    // a quarter of the way round is on the right
    const quarter = boxOf([shape.subpaths[12]])
    expect(quarter.minX).toBeGreaterThan(40)
  })

  it('joins the bars with a band into one piece, and leaves the middle open', () => {
    const shape = waveShape(heights, { ...RING, spine: 2 })
    expect(shape.joined).toBe(true)
    expect(pieces(shape.subpaths)).toBe(1)
    expect(shape.hollow).toBeCloseTo(26, 6)
    const pts = pointsOf(shape.subpaths)
    expect(Math.min(...pts.map(reach))).toBeGreaterThan(13 - 0.05)
  })

  it('can grow the bars both ways from a circle between the two', () => {
    const shape = waveShape(heights, { ...RING, side: 'both', spine: 1.5 })
    expect(pieces(shape.subpaths)).toBe(1)
    const pts = pointsOf(shape.subpaths)
    expect(Math.min(...pts.map(reach))).toBeGreaterThan(15 - 0.05)
  })

  it('refuses a middle that is larger than the ring', () => {
    expect(() => waveShape(heights, { ...RING, inner: 80 })).toThrow(/smaller than the ring/)
    expect(() => waveShape(heights, { ...RING, spine: 15 })).toThrow(/band/)
  })
})

describe('the file', () => {
  const wave = waveShape([0.2, 1, 0.5, 0.7], BARS)
  const code = encodeQr('https://example.com/song', 'M')
  // a stand-in for a line of text: one block 40 wide with 5 mm capitals, its baseline at 0
  const caption = { subpaths: rectPath(0, -5, 40, 5), capHeight: 5 }

  it('engraves the waveform in black, or cuts it out in red', () => {
    const engraved = waveArt(wave, { cut: false, qr: null, caption: null, gap: 4 })
    expect(pathIn(engraved.group, 'waveform').style.fill).toBe(ENGRAVE_COLOR)
    const cut = waveArt(wave, { cut: true, qr: null, caption: null, gap: 4 })
    expect(pathIn(cut.group, 'waveform').style.stroke).toBe(CUT_COLOR)
    expect(pathIn(cut.group, 'waveform').style.fill).toBeNull()
    expect(engraved.page).toEqual({ x: -PAGE_MARGIN, y: -PAGE_MARGIN, width: 100 + 2 * PAGE_MARGIN, height: 30 + 2 * PAGE_MARGIN })
  })

  it('centres the text under the waveform', () => {
    const art = waveArt(wave, { cut: false, qr: null, caption, gap: 4 })
    const b = boxOf(pathIn(art.group, 'caption').subpaths)
    expect((b.minX + b.maxX) / 2).toBeCloseTo(50, 6)
    expect(b.minY).toBeCloseTo(34, 6)
    expect(b.maxY).toBeCloseTo(39, 6)
    expect(art.page.y + art.page.height).toBeCloseTo(39 + PAGE_MARGIN, 6)
  })

  it('puts the code beside the waveform, centred on it', () => {
    const art = waveArt(wave, { cut: false, qr: { code, side: 25, place: 'right', engrave: 'squares' }, caption: null, gap: 4 })
    expect(art.qr).toEqual({ x: 104, y: 2.5, side: 25, place: 'right' })
    const b = boxOf(pathIn(art.group, 'qr-code').subpaths)
    // the dark squares lie inside the empty border
    expect(b.minX).toBeGreaterThan(104)
    expect(b.maxX).toBeLessThan(129)
    expect(art.page.width).toBeCloseTo(129 + 2 * PAGE_MARGIN, 6)
  })

  it('puts the code under the text', () => {
    const art = waveArt(wave, { cut: false, qr: { code, side: 20, place: 'below', engrave: 'squares' }, caption, gap: 4 })
    expect(art.qr?.x).toBeCloseTo(40, 6)
    expect(art.qr?.y).toBeCloseTo(43, 6)
    expect(art.page.y + art.page.height).toBeCloseTo(63 + PAGE_MARGIN, 6)
  })

  it('fits the code in the middle of a ring, shrinking it to fit', () => {
    const ring = waveShape(Array.from({ length: 40 }, () => 0.5), { ...BARS, style: 'ring', side: 'up', outer: 80, inner: 40 })
    const art = waveArt(ring, { cut: false, qr: { code, side: 50, place: 'inside', engrave: 'squares' }, caption: null, gap: 4 })
    const side = qrInside(40)
    expect(art.qr?.side).toBeCloseTo(side, 6)
    expect(art.qr?.x).toBeCloseTo(40 - side / 2, 6)
    expect(art.qr?.y).toBeCloseTo(40 - side / 2, 6)
    // its corners stay inside the open middle
    expect(Math.hypot(side / 2, side / 2)).toBeLessThan(20)
    // a waveform without a middle puts it beside instead
    const beside = waveArt(wave, { cut: false, qr: { code, side: 20, place: 'inside', engrave: 'squares' }, caption: null, gap: 4 })
    expect(beside.qr?.place).toBe('right')
  })
})
