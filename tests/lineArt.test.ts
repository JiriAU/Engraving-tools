import { describe, expect, it } from 'vitest'
import type { Pt, Subpath } from '../src/renderer/src/core/bezier/cubic'
import {
  type InkImage,
  LINE_ART_DEFAULTS,
  LINE_ART_STYLES,
  LINE_ART_USES,
  type LineArt,
  type LineArtSettings,
  type LineArtStyle,
  MAX_MARKS,
  coarser,
  inkSampler,
  makeLineArt,
  ribbon,
  ribbons,
  stipple
} from '../src/renderer/src/core/lineart'
import { preflight } from '../src/renderer/src/core/preflight/preflight'
import { piecesOf, regionArea, regionOfArtwork, ringArea } from '../src/renderer/src/core/shape/region'
import { ENGRAVE_COLOR } from '../src/renderer/src/core/svg/laser'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

const W = 60
const H = 40

/** A picture of `across` by `down` pixels whose ink is given for every place, 0 to 1 across and down. */
function picture(inkAt: (u: number, v: number) => number, across = 240, down = 160): InkImage {
  const data = new Float32Array(across * down)
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) data[y * across + x] = inkAt((x + 0.5) / across, (y + 0.5) / down)
  return { data, width: across, height: down }
}

const flat = (v: number): InkImage => picture(() => v)
/** Nothing at the left edge, everything at the right. */
const ramp = picture((u) => u)
/** Nothing on the left half, everything on the right. */
const halves = picture((u) => (u < 0.5 ? 0 : 1))

function settings(style: LineArtStyle, over: Partial<LineArtSettings> = {}): LineArtSettings {
  return { ...LINE_ART_DEFAULTS[style], style, thinnest: 0.1, ...over }
}

function draw(ink: InkImage, style: LineArtStyle, over: Partial<LineArtSettings> = {}): LineArt {
  return makeLineArt(ink, W, H, settings(style, over))
}

function subpaths(art: LineArt): Subpath[] {
  return art.group.children.filter((c): c is FlatPath => c.type === 'path').flatMap((c) => c.subpaths)
}

/** The points the outlines pass through. */
function corners(art: LineArt): Pt[] {
  return subpaths(art).flatMap((sp) => [sp.start, ...sp.segs.map((seg) => seg.p)])
}

/** The middle of every closed outline, and how far across it is. */
function blobs(art: LineArt): { x: number; y: number; across: number }[] {
  return subpaths(art).map((sp) => {
    const points = [sp.start, ...sp.segs.map((seg) => seg.p)]
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, across: Math.max(...xs) - Math.min(...xs) }
  })
}

describe('reading the photo', () => {
  it('makes a picture coarser by taking means', () => {
    const fine: InkImage = { data: Float32Array.from([0, 1, 1, 1, 0, 1, 0, 0, 0.5, 0.5, 1, 1]), width: 4, height: 3 }
    const half = coarser(fine, 2)
    expect([half.width, half.height]).toEqual([2, 2])
    expect(Array.from(half.data)).toEqual([0.5, 0.5, 0.5, 1])
    expect(coarser(fine, 1)).toBe(fine)
    expect(coarser(fine, 0.4)).toBe(fine)
  })

  it('reads between the pixels, and at an edge what is at the edge', () => {
    const read = inkSampler(ramp, W, H, 1)
    expect(read.at(30, 20)).toBeCloseTo(0.5, 2)
    expect(read.at(15, 5)).toBeCloseTo(0.25, 2)
    expect(read.at(45, 35)).toBeCloseTo(0.75, 2)
    // past the edge the edge goes on
    expect(read.at(-5, 20)).toBeCloseTo(read.at(0, 20), 6)
    expect(read.at(200, 20)).toBeCloseTo(read.at(W, 20), 6)
    expect(read.at(0, 20)).toBeLessThan(0.03)
    expect(read.at(W, 20)).toBeGreaterThan(0.97)
  })

  it('smooths away what is finer than the marks', () => {
    // stripes two pixels wide: a quarter of a millimetre
    const stripes = picture((u) => (Math.floor(u * 240) % 2 === 0 ? 1 : 0))
    const read = inkSampler(stripes, W, H, 2)
    for (const x of [10.1, 20.3, 33.7, 47.2]) expect(read.at(x, 20)).toBeCloseTo(0.5, 1)
    // an edge between two halves stays an edge, a little softer
    const edge = inkSampler(halves, W, H, 2)
    expect(edge.at(26, 20)).toBeLessThan(0.05)
    expect(edge.at(34, 20)).toBeGreaterThan(0.95)
    expect(edge.at(30, 20)).toBeCloseTo(0.5, 1)
  })

  it('refuses a picture with nothing in it', () => {
    expect(() => inkSampler({ data: new Float32Array(0), width: 0, height: 0 }, W, H, 1)).toThrow(/no photo/)
  })
})

describe('a line as an outline', () => {
  const line: Pt[] = Array.from({ length: 11 }, (_, i) => ({ x: i, y: 5 }))

  it('goes along one side and back along the other', () => {
    const ring = ribbon(line, line.map(() => 0.6))
    expect(ring).toHaveLength(22)
    expect(Math.abs(ringArea(ring))).toBeCloseTo(10 * 0.6, 9)
    for (const p of ring) expect(Math.abs(p.y - 5)).toBeCloseTo(0.3, 9)
    // a line that thickens toward its end is a wedge
    const wedge = ribbon(line, line.map((_, i) => i / 10))
    expect(Math.abs(ringArea(wedge))).toBeCloseTo(5, 9)
  })

  it('stops where the photo asks for less than half the thinnest line', () => {
    // asked for: 0 up to 0.5 and back to 0
    const wanted = line.map((_, i) => 0.5 - Math.abs(i - 5) / 10)
    const drawn = ribbons(line, wanted, 0.4)
    expect(drawn).toHaveLength(1)
    const xs = drawn[0].map((p) => p.x)
    // drawn where at least 0.2 is asked for: from 2 to 8
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([2, 8])
    // and nowhere thinner than the thinnest line
    for (const p of drawn[0]) expect(Math.abs(p.y - 5)).toBeGreaterThanOrEqual(0.2 - 1e-9)
    expect(Math.max(...drawn[0].map((p) => Math.abs(p.y - 5)))).toBeCloseTo(0.25, 9)
    // or than a least thickness given apart from where the line stops
    const safe = ribbons(line, wanted, 0.4, false, 0.44)
    expect(Math.min(...safe[0].map((p) => p.x))).toBe(2)
    for (const p of safe[0]) expect(Math.abs(p.y - 5)).toBeGreaterThanOrEqual(0.22 - 1e-9)
  })

  it('gives a line with a gap as two outlines, and leaves out a stub', () => {
    const gap = ribbons(line, [1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1], 0.4)
    expect(gap).toHaveLength(2)
    // one place alone is no line; two places a millimetre apart are, when that is twice the thinnest line
    expect(ribbons(line, [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 0.4)).toHaveLength(0)
    expect(ribbons(line, [0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0], 0.4)).toHaveLength(1)
    expect(ribbons(line, [0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0], 0.6)).toHaveLength(0)
  })

  it('keeps a line whole when asked, at the thinnest line where nothing is wanted', () => {
    const whole = ribbons(line, line.map(() => 0), 0.4, true)
    expect(whole).toHaveLength(1)
    expect(Math.abs(ringArea(whole[0]))).toBeCloseTo(10 * 0.4, 9)
  })
})

describe('halftone dots', () => {
  it('draws rows of round dots whose area follows the photo', () => {
    const art = draw(flat(0.5), 'halftone', { spacing: 2, angle: 0, fullness: 0.9 })
    // one dot for every square of the spacing, the rows on the edges included
    expect(art.marks).toBe((W / 2 + 1) * (H / 2 + 1))
    // a dot is 0.9 of the spacing across where everything is engraved, and has half that area here
    const across = 2 * 0.9 * Math.sqrt(0.5)
    const inside = blobs(art).filter((b) => b.x > 3 && b.x < W - 3 && b.y > 3 && b.y < H - 3)
    expect(inside.length).toBeGreaterThan(200)
    for (const b of inside) expect(b.across).toBeCloseTo(across, 2)
    expect(art.coverage).toBeCloseTo((Math.PI / 4) * 0.81 * 0.5, 2)
    expect(art.capped).toBe(false)
  })

  it('makes the dots larger where more is to be engraved', () => {
    const art = draw(ramp, 'halftone', { spacing: 2, angle: 0 })
    const dots = blobs(art).filter((b) => b.y > 3 && b.y < H - 3)
    const mean = (from: number, to: number): number => {
      const some = dots.filter((b) => b.x > from && b.x < to)
      return some.reduce((n, b) => n + b.across, 0) / some.length
    }
    expect(mean(10, 20)).toBeLessThan(mean(25, 35))
    expect(mean(25, 35)).toBeLessThan(mean(40, 50))
    // across, a dot grows with the square root of what is asked for
    expect(mean(43, 47) / mean(13, 17)).toBeCloseTo(Math.sqrt(45 / 15), 1)
  })

  it('leaves out dots smaller than the laser draws', () => {
    const fine = draw(ramp, 'halftone', { spacing: 2, angle: 0, thinnest: 0.1 })
    const coarse = draw(ramp, 'halftone', { spacing: 2, angle: 0, thinnest: 0.8 })
    expect(coarse.marks).toBeLessThan(fine.marks)
    // a dot is a tenth larger than the laser's line at least
    for (const b of blobs(coarse).filter((d) => d.x > 2 && d.x < W - 2 && d.y > 2 && d.y < H - 2)) expect(b.across).toBeGreaterThanOrEqual(0.88 - 0.01)
    // the left edge, where next to nothing is asked for, stays clear
    expect(Math.min(...blobs(coarse).map((b) => b.x))).toBeGreaterThan(5)
    expect(draw(flat(0), 'halftone').marks).toBe(0)
  })

  it('turns the rows, and cuts the dots on the edge to the picture', () => {
    const straight = draw(flat(1), 'halftone', { spacing: 3, angle: 0 })
    const turned = draw(flat(1), 'halftone', { spacing: 3, angle: 45 })
    expect(Math.abs(turned.marks - straight.marks)).toBeLessThan(30)
    // rows turned by 45 degrees: neighbours lie on a diagonal
    const near = blobs(turned).filter((b) => Math.hypot(b.x - W / 2, b.y - H / 2) < 3.2 && Math.hypot(b.x - W / 2, b.y - H / 2) > 0.1)
    expect(near.length).toBe(4)
    for (const b of near) expect(Math.abs(Math.abs(b.x - W / 2) - Math.abs(b.y - H / 2))).toBeLessThan(0.05)
    for (const art of [straight, turned]) {
      for (const p of corners(art)) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-6)
        expect(p.x).toBeLessThanOrEqual(W + 1e-6)
        expect(p.y).toBeGreaterThanOrEqual(-1e-6)
        expect(p.y).toBeLessThanOrEqual(H + 1e-6)
      }
    }
  })

  it('refuses more dots than a laser program opens gladly', () => {
    expect(MAX_MARKS).toBe(30000)
    expect(() => draw(flat(0.5), 'halftone', { spacing: 0.2 })).toThrow(/more than 30,000 dots/)
  })
})

describe('hatch lines', () => {
  it('draws lines side by side whose thickness follows the photo', () => {
    const art = draw(flat(0.5), 'hatch', { spacing: 2, angle: 0, fullness: 0.8 })
    // level lines, one for every spacing down the picture
    expect(art.marks).toBe(H / 2)
    // each 0.8 of the spacing thick at most, and half that here
    expect(art.coverage).toBeCloseTo(0.8 * 0.5, 2)
    const lines = blobs(art)
    for (const b of lines) expect(b.across).toBeCloseTo(W, 1)
  })

  it('leaves the light parts clear and stops the lines there', () => {
    const art = draw(halves, 'hatch', { spacing: 2, angle: 0 })
    const xs = corners(art).map((p) => p.x)
    // nothing on the left half but the soft edge between the halves
    expect(Math.min(...xs)).toBeGreaterThan(27)
    expect(Math.max(...xs)).toBeCloseTo(W, 6)
    expect(art.marks).toBe(H / 2)
    expect(draw(flat(0), 'hatch').marks).toBe(0)
    // a photo that asks for less than half the thinnest line everywhere has no lines either
    expect(draw(flat(0.02), 'hatch', { spacing: 1 }).marks).toBe(0)
    // at half the thinnest line and over, a line a tenth thicker than the thinnest is drawn
    const faint = draw(flat(0.08), 'hatch', { spacing: 1, angle: 0, fullness: 0.9 })
    expect(faint.marks).toBe(H)
    expect(faint.coverage).toBeCloseTo(0.11, 2)
  })

  it('turns the lines', () => {
    const art = draw(flat(0.5), 'hatch', { spacing: 2, angle: 90, fullness: 0.8 })
    expect(art.marks).toBe(W / 2)
    for (const b of blobs(art)) expect(b.across).toBeCloseTo(0.8, 1)
    const slanted = draw(flat(0.5), 'hatch', { spacing: 2, angle: 30, fullness: 0.8 })
    // slanted lines keep their thickness and their distance, so they cover as much
    expect(slanted.coverage).toBeCloseTo(0.4, 2)
  })

  it('refuses more lines than can be drawn while one waits', () => {
    expect(() => makeLineArt(flat(0.5), 600, 400, settings('hatch', { spacing: 0.2 }))).toThrow(/too many lines/)
  })
})

describe('crosshatch', () => {
  it('adds a direction for every step darker', () => {
    const light = draw(flat(0.3), 'crosshatch', { spacing: 2, angle: 0, layers: 3, fullness: 0.4 })
    const middle = draw(flat(0.6), 'crosshatch', { spacing: 2, angle: 0, layers: 3, fullness: 0.4 })
    const dark = draw(flat(1), 'crosshatch', { spacing: 2, angle: 0, layers: 3, fullness: 0.4 })
    // under a third: level lines only, each 0.9 of its full 0.8 thick
    expect(light.marks).toBe(H / 2)
    expect(light.coverage).toBeCloseTo(0.4 * 0.9, 2)
    // then upright lines across them
    expect(middle.marks).toBe(H / 2 + W / 2)
    expect(middle.coverage).toBeGreaterThan(light.coverage + 0.1)
    // then slanted ones
    expect(dark.marks).toBeGreaterThan(middle.marks + 20)
    // three sets of lines that each cover 0.4 leave 0.6 x 0.6 x 0.6 clear
    expect(dark.coverage).toBeCloseTo(1 - 0.6 ** 3, 1)
  })

  it('joins the lines where they cross, so nothing is engraved twice', () => {
    const art = draw(ramp, 'crosshatch', { spacing: 2, angle: 20 })
    const found = preflight(art.group, { minLine: 0.1, dpi: 254 }).findings.map((f) => f.kind)
    expect(found).not.toContain('overlap')
    expect(found).not.toContain('duplicate')
    // the crossing lines of the dark side hang together as a net
    expect(piecesOf(regionOfArtwork(art.group)).length).toBeLessThan(art.marks)
  })

  it('uses two to four directions', () => {
    const two = draw(flat(1), 'crosshatch', { spacing: 2, layers: 2 })
    const four = draw(flat(1), 'crosshatch', { spacing: 2, layers: 4 })
    const many = draw(flat(1), 'crosshatch', { spacing: 2, layers: 9 })
    const few = draw(flat(1), 'crosshatch', { spacing: 2, layers: 0 })
    expect(four.marks).toBeGreaterThan(two.marks)
    expect(many.marks).toBe(four.marks)
    expect(few.marks).toBe(two.marks)
  })
})

describe('the spiral', () => {
  it('is one line from the middle to the edge of the circle that fits in the picture', () => {
    const art = draw(ramp, 'spiral', { spacing: 1.5 })
    expect(art.marks).toBe(1)
    expect(subpaths(art)).toHaveLength(1)
    const far = Math.max(...corners(art).map((p) => Math.hypot(p.x - W / 2, p.y - H / 2)))
    expect(far).toBeLessThanOrEqual(H / 2 + 0.01)
    expect(far).toBeGreaterThan(H / 2 - 1.5)
  })

  it('is thicker where more is to be engraved, and never thinner than the laser draws', () => {
    const light = draw(flat(0), 'spiral', { spacing: 2, fullness: 0.9, thinnest: 0.2 })
    const dark = draw(flat(1), 'spiral', { spacing: 2, fullness: 0.9, thinnest: 0.2 })
    // the line winds from 1 mm off the middle out to 0.9 mm short of the circle's edge
    const wound = Math.PI * (19.1 ** 2 - 1)
    // drawn a tenth over the thinnest line, with its turns 2 apart, it covers 0.22 in 2 of that
    expect((light.coverage * W * H) / wound).toBeCloseTo(0.11, 2)
    expect((dark.coverage * W * H) / wound).toBeCloseTo(0.9, 1)
    expect(light.marks).toBe(1)
    expect(preflight(light.group, { minLine: 0.2, dpi: 254 }).findings.map((f) => f.kind)).not.toContain('thin')
  })

  it('goes on into the corners when asked, cut by the edge of the picture', () => {
    const art = draw(flat(0.5), 'spiral', { spacing: 2, corners: true })
    expect(art.marks).toBeGreaterThan(4)
    const points = corners(art)
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6)
      expect(p.x).toBeLessThanOrEqual(W + 1e-6)
      expect(p.y).toBeGreaterThanOrEqual(-1e-6)
      expect(p.y).toBeLessThanOrEqual(H + 1e-6)
    }
    expect(Math.max(...points.map((p) => Math.hypot(p.x - W / 2, p.y - H / 2)))).toBeGreaterThan(Math.hypot(W, H) / 2 - 2.5)
    // the whole picture is covered as evenly as the circle was
    expect(art.coverage).toBeCloseTo(0.9 * 0.5, 1)
  })

  it('refuses a line too long to draw while one waits', () => {
    expect(() => makeLineArt(flat(0.5), 900, 900, settings('spiral', { spacing: 0.2 }))).toThrow(/too long a line/)
  })
})

describe('stipple', () => {
  it('scatters as many dots as cover the asked share of what is engraved', () => {
    const art = draw(flat(0.5), 'stipple', { dot: 0.5, fullness: 0.4 })
    const wanted = (0.4 * 0.5 * W * H) / ((Math.PI * 0.25) / 4)
    expect(art.marks).toBeGreaterThan(wanted * 0.97)
    expect(art.marks).toBeLessThanOrEqual(Math.round(wanted))
    expect(art.coverage).toBeCloseTo(0.2, 2)
    for (const b of blobs(art)) expect(b.across).toBeCloseTo(0.5, 6)
  })

  it('puts more dots where more is to be engraved', () => {
    const made = stipple(ramp, W, H, 0.5, 0.4, 1)
    const count = (from: number, to: number): number => made.dots.filter((d) => d.x >= from && d.x < to).length
    // three times as much is asked for around 45 as around 15
    const ratio = count(40, 50) / count(10, 20)
    expect(ratio).toBeGreaterThan(2.2)
    expect(ratio).toBeLessThan(3.8)
    // and nothing where nothing is
    expect(stipple(halves, W, H, 0.5, 0.4, 1).dots.filter((d) => d.x < 29).length).toBe(0)
    expect(draw(flat(0), 'stipple').marks).toBe(0)
  })

  it('keeps every dot in the picture and off its neighbours', () => {
    const made = stipple(picture((u, v) => 0.3 + 0.7 * u * v), W, H, 0.6, 0.7, 3)
    expect(made.dots.length).toBeGreaterThan(1000)
    for (const d of made.dots) {
      expect(d.x).toBeGreaterThanOrEqual(0.3 - 1e-9)
      expect(d.x).toBeLessThanOrEqual(W - 0.3 + 1e-9)
      expect(d.y).toBeGreaterThanOrEqual(0.3 - 1e-9)
      expect(d.y).toBeLessThanOrEqual(H - 0.3 + 1e-9)
    }
    const sorted = [...made.dots].sort((a, b) => a.x - b.x)
    let nearest = Infinity
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length && sorted[j].x - sorted[i].x < 0.7; j++) nearest = Math.min(nearest, Math.hypot(sorted[j].x - sorted[i].x, sorted[j].y - sorted[i].y))
    }
    expect(nearest).toBeGreaterThanOrEqual(0.6)
  })

  it('spreads the dots evenly, without lining them up', () => {
    const made = stipple(flat(0.5), W, H, 0.5, 0.4, 1)
    // on an even grey the nearest neighbour of every dot is about as far away as in a regular pattern
    const cell = Math.sqrt((W * H) / made.dots.length)
    const sorted = [...made.dots].sort((a, b) => a.x - b.x)
    let close = 0
    for (let i = 0; i < sorted.length; i++) {
      let nearest = Infinity
      for (let j = i - 1; j >= 0 && sorted[i].x - sorted[j].x < cell; j--) nearest = Math.min(nearest, Math.hypot(sorted[j].x - sorted[i].x, sorted[j].y - sorted[i].y))
      for (let j = i + 1; j < sorted.length && sorted[j].x - sorted[i].x < cell; j++) nearest = Math.min(nearest, Math.hypot(sorted[j].x - sorted[i].x, sorted[j].y - sorted[i].y))
      if (nearest < 0.6 * cell) close++
    }
    // thrown by chance, more than a third of the dots would have a neighbour that close
    expect(close / sorted.length).toBeLessThan(0.05)
  })

  it('gives the same dots for the same number, and others for another', () => {
    const a = stipple(ramp, W, H, 0.5, 0.4, 7)
    const b = stipple(ramp, W, H, 0.5, 0.4, 7)
    const c = stipple(ramp, W, H, 0.5, 0.4, 8)
    expect(b.dots).toEqual(a.dots)
    expect(c.dots).not.toEqual(a.dots)
    expect(Math.abs(c.dots.length - a.dots.length)).toBeLessThan(a.dots.length * 0.03)
  })

  it('makes no more dots than the most allowed, and says so', () => {
    const art = makeLineArt(flat(1), 300, 200, settings('stipple', { dot: 0.3, fullness: 0.6 }))
    expect(art.capped).toBe(true)
    expect(art.marks).toBeLessThanOrEqual(MAX_MARKS)
    expect(art.marks).toBeGreaterThan(MAX_MARKS * 0.95)
    expect(draw(flat(0.5), 'stipple').capped).toBe(false)
  })
})

describe('every style', () => {
  /** A dark ball on a ground that gets darker to the right: every tone and every direction of edge. */
  const scene = picture((u, v) => {
    const r = Math.hypot((u - 0.45) * 1.5, v - 0.5)
    return r < 0.3 ? 0.35 + 2 * r : 0.1 + 0.5 * u
  })

  it('is one filled shape to engrave, the size of the picture', () => {
    expect(LINE_ART_STYLES).toEqual(['halftone', 'hatch', 'crosshatch', 'spiral', 'stipple'])
    for (const style of LINE_ART_STYLES) {
      const art = draw(scene, style)
      expect(art.bounds).toEqual({ x: 0, y: 0, width: W, height: H })
      expect(art.group.children).toHaveLength(1)
      const path = art.group.children[0] as FlatPath
      expect(path.style.fill).toBe(ENGRAVE_COLOR)
      expect(path.style.stroke).toBeNull()
      expect(art.marks).toBeGreaterThan(0)
      expect(art.segments).toBe(path.subpaths.reduce((n, sp) => n + sp.segs.length, 0))
      for (const sp of path.subpaths) expect(sp.closed).toBe(true)
      expect(art.coverage).toBeGreaterThan(0.05)
      expect(art.coverage).toBeLessThan(0.8)
      // what the file says is engraved is what its shapes cover
      // (measured finely: small dots are round, not the few-sided shapes a coarse measure takes them for)
      expect(regionArea(regionOfArtwork(art.group, 0.001)) / (W * H), style).toBeCloseTo(art.coverage, 2)
    }
  })

  it('engraves more of a darker photo', () => {
    for (const style of LINE_ART_STYLES) {
      const light = draw(flat(0.25), style).coverage
      const dark = draw(flat(0.75), style).coverage
      expect(dark, style).toBeGreaterThan(light * 1.6)
    }
  })

  it('passes the artwork check: nothing too thin, nothing twice, nothing left open', () => {
    for (const style of LINE_ART_STYLES) {
      // every style at a fine laser line, and those that draw lines at a coarse one too
      for (const thinnest of style === 'stipple' || style === 'crosshatch' ? [0.1] : [0.1, 0.25]) {
        const art = draw(scene, style, { thinnest })
        const found = preflight(art.group, { minLine: thinnest, dpi: 254 })
        expect(found.partial, style).toBe(false)
        expect(found.findings.map((f) => f.kind), `${style} ${thinnest}`).toEqual([])
      }
    }
  }, 30000)

  it('keeps a spiral that is as thin as it gets all the way thick enough for the laser', () => {
    // nothing to engrave anywhere: the whole line is drawn a tenth over the thinnest line, round all its turns
    const art = draw(flat(0), 'spiral', { spacing: 0.8, thinnest: 0.1 })
    expect(art.marks).toBe(1)
    expect(preflight(art.group, { minLine: 0.1, dpi: 254 }).findings.map((f) => f.kind)).toEqual([])
  }, 30000)

  it('has only the settings that mean something to it', () => {
    expect(LINE_ART_USES.stipple).toEqual({ spacing: false, angle: false, layers: false, dot: true, corners: false, seed: true })
    expect(LINE_ART_USES.spiral.corners).toBe(true)
    expect(LINE_ART_USES.crosshatch.layers).toBe(true)
    for (const style of LINE_ART_STYLES) expect(LINE_ART_DEFAULTS[style].fullness).toBeGreaterThan(0)
  })

  it('puts numbers that make no sense back in range, and refuses a picture without a size', () => {
    for (const style of LINE_ART_STYLES) {
      const art = draw(scene, style, { spacing: Number.NaN, angle: Number.NaN, fullness: 7, layers: Number.NaN, dot: -1, thinnest: Number.NaN, seed: Number.NaN })
      expect(art.marks, style).toBeGreaterThan(0)
      expect(Number.isFinite(art.coverage)).toBe(true)
    }
    expect(() => makeLineArt(scene, 0, H, settings('hatch'))).toThrow(/needs a size/)
    // marks cannot stand closer than one and a half times the thinnest line
    const close = draw(flat(0.5), 'hatch', { spacing: 0.01, angle: 0, thinnest: 0.4 })
    expect(close.marks).toBe(2 * Math.floor(H / 2 / 0.6))
  })
})
