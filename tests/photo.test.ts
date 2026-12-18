import { describe, expect, it } from 'vitest'
import { LEAST_CROP, WHOLE, cropToShape, dragCrop, shapeOfCrop } from '../src/renderer/src/core/raster/crop'
import { DITHERS, type DitherKind, type Dots, dither, ditherRgba, filePixels, halftoneStep, inked, isDither } from '../src/renderer/src/core/raster/dither'
import { type GreyImage, PLAIN_TONE, adjust, autoLevels, blur, inkOf, reduce, toGrey, toneOf } from '../src/renderer/src/core/raster/grey'
import { getPngDpi, greyPng, isPng } from '../src/renderer/src/core/raster/png'

const KINDS: DitherKind[] = DITHERS.map((d) => d.value)
const dots = (kind: DitherKind, cell = 6, angle = 45): Dots => ({ kind, cell, angle })
const NO_SHARPEN = { amount: 0, radius: 1 }

function flat(width: number, height: number, value: number): Float32Array {
  return new Float32Array(width * height).fill(value)
}

function share(made: Uint8Array): number {
  let n = 0
  for (const v of made) n += v
  return n / made.length
}

function greyOf(width: number, height: number, at: (x: number, y: number) => number): GreyImage {
  const data = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = at(x, y)
  return { width, height, data, alpha: null }
}

describe('greys of a picture', () => {
  it('reads black, white and the colours by how light they look', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255])
    const grey = toGrey(rgba, 5, 1)
    expect(grey.alpha).toBeNull()
    expect(grey.data[0]).toBe(0)
    expect(grey.data[1]).toBeCloseTo(1, 6)
    // green looks lightest, blue darkest
    expect(grey.data[3]).toBeGreaterThan(grey.data[2])
    expect(grey.data[2]).toBeGreaterThan(grey.data[4])
    expect(grey.data[2] + grey.data[3] + grey.data[4]).toBeCloseTo(1, 6)
  })

  it('keeps how solid the pixels are only when some are clear', () => {
    const grey = toGrey(new Uint8ClampedArray([10, 10, 10, 255, 200, 200, 200, 51]), 2, 1)
    expect(grey.alpha).not.toBeNull()
    expect(grey.alpha?.[0]).toBe(1)
    expect(grey.alpha?.[1]).toBeCloseTo(0.2, 6)
  })

  it('does not engrave clear pixels, whatever their colour', () => {
    const grey = toGrey(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255]), 3, 1)
    const ink = inkOf(grey)
    expect(ink[0]).toBe(0)
    expect(ink[1]).toBe(1)
    expect(ink[2]).toBeCloseTo(0, 6)
  })
})

describe('tone', () => {
  it('leaves a picture alone when nothing is set', () => {
    for (const v of [0, 0.2, 0.5, 0.77, 1]) expect(toneOf(v, PLAIN_TONE)).toBeCloseTo(v, 9)
  })

  it('stretches the greys between the black and the white point', () => {
    const tone = { ...PLAIN_TONE, black: 0.2, white: 0.8 }
    expect(toneOf(0.1, tone)).toBe(0)
    expect(toneOf(0.2, tone)).toBe(0)
    expect(toneOf(0.5, tone)).toBeCloseTo(0.5, 9)
    expect(toneOf(0.8, tone)).toBe(1)
    expect(toneOf(0.95, tone)).toBe(1)
  })

  it('still works when the black point is put above the white point', () => {
    const tone = { ...PLAIN_TONE, black: 0.9, white: 0.1 }
    for (const v of [0, 0.5, 1]) {
      const t = toneOf(v, tone)
      expect(Number.isFinite(t)).toBe(true)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(t).toBeLessThanOrEqual(1)
    }
  })

  it('moves the middle greys with brightness and leaves black and white', () => {
    const lighter = { ...PLAIN_TONE, brightness: 0.5 }
    const darker = { ...PLAIN_TONE, brightness: -0.5 }
    expect(toneOf(0, lighter)).toBe(0)
    expect(toneOf(1, lighter)).toBe(1)
    expect(toneOf(0.5, lighter)).toBeGreaterThan(0.5)
    expect(toneOf(0.5, darker)).toBeLessThan(0.5)
  })

  it('pushes greys away from the middle with more contrast, and toward it with less', () => {
    const hard = { ...PLAIN_TONE, contrast: 0.6 }
    const soft = { ...PLAIN_TONE, contrast: -0.6 }
    expect(toneOf(0.5, hard)).toBeCloseTo(0.5, 9)
    expect(toneOf(0.3, hard)).toBeLessThan(0.3)
    expect(toneOf(0.7, hard)).toBeGreaterThan(0.7)
    expect(toneOf(0.3, soft)).toBeGreaterThan(0.3)
    expect(toneOf(0.7, soft)).toBeLessThan(0.7)
    expect(toneOf(0, hard)).toBe(0)
    expect(toneOf(1, hard)).toBe(1)
  })

  it('never turns a lighter grey into a darker one', () => {
    const tone = { black: 0.1, white: 0.9, brightness: 0.4, contrast: 0.7, negative: false }
    let last = -1
    for (let i = 0; i <= 100; i++) {
      const t = toneOf(i / 100, tone)
      expect(t).toBeGreaterThanOrEqual(last)
      last = t
    }
  })

  it('swaps light and dark for a negative', () => {
    const tone = { ...PLAIN_TONE, negative: true }
    expect(toneOf(0, tone)).toBe(1)
    expect(toneOf(1, tone)).toBe(0)
    expect(toneOf(0.25, tone)).toBeCloseTo(0.75, 9)
  })

  it('finds the darkest and lightest greys of a flat picture, ignoring a few specks', () => {
    const grey = greyOf(100, 100, (x) => 0.3 + (0.4 * x) / 99)
    // a handful of specks of pure black and white
    grey.data[0] = 0
    grey.data[1] = 1
    const found = autoLevels(grey)
    expect(found.black).toBeGreaterThan(0.28)
    expect(found.black).toBeLessThan(0.33)
    expect(found.white).toBeGreaterThan(0.67)
    expect(found.white).toBeLessThan(0.72)
  })

  it('leaves the levels of a picture of one grey alone', () => {
    expect(autoLevels(greyOf(10, 10, () => 0.4))).toEqual({ black: 0, white: 1 })
  })

  it('does not count clear pixels when finding the levels', () => {
    const grey = greyOf(10, 10, (x) => (x < 5 ? 0 : 0.5 + 0.03 * x))
    grey.alpha = new Float32Array(100)
    for (let y = 0; y < 10; y++) for (let x = 5; x < 10; x++) grey.alpha[y * 10 + x] = 1
    expect(autoLevels(grey, 0).black).toBeGreaterThan(0.6)
  })
})

describe('sharpening', () => {
  it('blurs without making a flat picture lighter or darker', () => {
    const out = blur(flat(20, 12, 0.37), 20, 12, 2.5)
    for (const v of out) expect(v).toBeCloseTo(0.37, 5)
  })

  it('spreads a step over a few pixels when it blurs', () => {
    const step = greyOf(40, 3, (x) => (x < 20 ? 0 : 1))
    const out = blur(step.data, 40, 3, 2)
    expect(out[40 + 5]).toBeCloseTo(0, 4)
    expect(out[40 + 35]).toBeCloseTo(1, 4)
    expect(out[40 + 19]).toBeGreaterThan(0.2)
    expect(out[40 + 19]).toBeLessThan(0.5)
    expect(out[40 + 20]).toBeCloseTo(1 - out[40 + 19], 5)
  })

  it('makes an edge steeper and leaves flat areas as they are', () => {
    const step = greyOf(40, 5, (x) => (x < 20 ? 0.4 : 0.6))
    const sharp = adjust(step, PLAIN_TONE, { amount: 1, radius: 1.5 })
    expect(sharp.data[2 * 40 + 5]).toBeCloseTo(0.4, 3)
    expect(sharp.data[2 * 40 + 35]).toBeCloseTo(0.6, 3)
    expect(sharp.data[2 * 40 + 19]).toBeLessThan(0.4)
    expect(sharp.data[2 * 40 + 20]).toBeGreaterThan(0.6)
  })

  it('keeps every grey between black and white', () => {
    const step = greyOf(30, 4, (x) => (x < 15 ? 0.02 : 0.98))
    const sharp = adjust(step, PLAIN_TONE, { amount: 3, radius: 2 })
    for (const v of sharp.data) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('does not draw a halo along the edge of a cut-out', () => {
    // a mid-grey shape whose clear surround happens to be stored as black
    const grey = greyOf(30, 5, (x) => (x < 15 ? 0.5 : 0))
    grey.alpha = new Float32Array(150)
    for (let y = 0; y < 5; y++) for (let x = 0; x < 15; x++) grey.alpha[y * 30 + x] = 1
    const sharp = adjust(grey, PLAIN_TONE, { amount: 2, radius: 2 })
    for (let x = 0; x < 15; x++) expect(sharp.data[2 * 30 + x]).toBeCloseTo(0.5, 3)
  })

  it('changes the tone first and sharpens after', () => {
    const step = greyOf(20, 3, (x) => (x < 10 ? 0.25 : 0.75))
    const out = adjust(step, { ...PLAIN_TONE, negative: true }, NO_SHARPEN)
    expect(out.data[20 + 2]).toBeCloseTo(0.75, 3)
    expect(out.data[20 + 17]).toBeCloseTo(0.25, 3)
    // the picture given is left as it was
    expect(step.data[20 + 2]).toBeCloseTo(0.25, 6)
  })
})

describe('dots', () => {
  it('knows its own names', () => {
    expect(KINDS).toEqual(['floyd', 'jarvis', 'stucki', 'atkinson', 'ordered', 'halftone'])
    expect(isDither('stucki')).toBe(true)
    expect(isDither('none')).toBe(false)
  })

  it.each(KINDS)('%s: leaves white alone and fills black', (kind) => {
    expect(share(dither(flat(40, 40, 0), 40, 40, dots(kind)))).toBe(0)
    expect(share(dither(flat(40, 40, 1), 40, 40, dots(kind)))).toBe(1)
  })

  it.each(KINDS.filter((k) => k !== 'atkinson'))('%s: covers as much of a flat grey as the grey is dark', (kind) => {
    for (const v of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(share(dither(flat(240, 240, v), 240, 240, dots(kind)))).toBeCloseTo(v, 1)
      expect(Math.abs(share(dither(flat(240, 240, v), 240, 240, dots(kind))) - v)).toBeLessThan(0.03)
    }
  })

  it('atkinson: keeps the middle grey and thins out the ends', () => {
    expect(share(dither(flat(240, 240, 0.5), 240, 240, dots('atkinson')))).toBeCloseTo(0.5, 1)
    expect(share(dither(flat(240, 240, 0.1), 240, 240, dots('atkinson')))).toBeLessThan(0.1)
    expect(share(dither(flat(240, 240, 0.9), 240, 240, dots('atkinson')))).toBeGreaterThan(0.9)
  })

  it.each(KINDS)('%s: gives the same dots every time', (kind) => {
    const ink = new Float32Array(60 * 40)
    for (let i = 0; i < ink.length; i++) ink[i] = (i % 60) / 59
    expect(dither(ink, 60, 40, dots(kind))).toEqual(dither(ink, 60, 40, dots(kind)))
    // and does not change what it was given
    expect(ink[59]).toBe(1)
  })

  it.each(KINDS)('%s: follows a ramp from light to dark', (kind) => {
    const w = 400
    const h = 80
    const ink = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ink[y * w + x] = x / (w - 1)
    const made = dither(ink, w, h, dots(kind))
    const band = (from: number, to: number): number => {
      let n = 0
      for (let y = 0; y < h; y++) for (let x = from; x < to; x++) n += made[y * w + x]
      return n / ((to - from) * h)
    }
    expect(band(0, 100)).toBeLessThan(band(100, 200))
    expect(band(100, 200)).toBeLessThan(band(200, 300))
    expect(band(200, 300)).toBeLessThan(band(300, 400))
  })

  it('ordered: draws a checkerboard at the middle grey', () => {
    const made = dither(flat(16, 16, 0.5), 16, 16, dots('ordered'))
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) expect(made[y * 16 + x]).toBe(made[0] ^ ((x + y) & 1))
  })

  it('halftone: draws separate round dots where it is light, a cell apart', () => {
    const cell = 10
    const made = dither(flat(100, 100, 0.2), 100, 100, { kind: 'halftone', cell, angle: 0 })
    // dots in rows: whole rows and columns between them stay empty
    const rowHas = (y: number): boolean => made.subarray(y * 100, (y + 1) * 100).some((v) => v === 1)
    const filled = Array.from({ length: 100 }, (_, y) => rowHas(y))
    expect(filled.some((v) => v)).toBe(true)
    expect(filled.some((v) => !v)).toBe(true)
    // the pattern repeats every cell
    for (let y = 0; y + cell < 100; y++) for (let x = 0; x + cell < 100; x++) expect(made[y * 100 + x]).toBe(made[(y + cell) * 100 + x + cell])
  })

  it('halftone: steps from dot to dot in whole pixels, as near to what is asked as they allow', () => {
    expect(halftoneStep(10, 0)).toEqual({ x: 10, y: 0 })
    expect(halftoneStep(5, 45)).toEqual({ x: 4, y: 4 })
    expect(halftoneStep(8, 90)).toEqual({ x: 0, y: 8 })
    // never so small that no grey can be shown
    expect(halftoneStep(0.3, 45)).toEqual({ x: 2, y: 0 })
    // turned rows repeat exactly, so no bands or tiles appear
    const made = dither(flat(96, 96, 0.35), 96, 96, { kind: 'halftone', cell: 5, angle: 45 })
    for (let y = 0; y + 4 < 96; y++) for (let x = 0; x + 4 < 96; x++) expect(made[y * 96 + x]).toBe(made[(y + 4) * 96 + x + 4])
    for (let y = 4; y < 96; y++) for (let x = 0; x + 4 < 96; x++) expect(made[y * 96 + x]).toBe(made[(y - 4) * 96 + x + 4])
  })

  it('halftone: shows as many greys as a square has pixels, each with its exact share', () => {
    // a step of 4 across and 4 down: 32 pixels to a square
    for (let n = 0; n <= 32; n++) {
      const made = dither(flat(64, 64, (n + 0.5) / 32 - 1e-6), 64, 64, { kind: 'halftone', cell: 5, angle: 45 })
      expect(share(made)).toBeCloseTo(Math.min(32, n) / 32, 9)
    }
  })

  it('halftone: draws large dots where they fall, with the right share of the area', () => {
    for (const v of [0, 0.2, 0.5, 0.8, 1]) {
      const made = dither(flat(300, 300, v), 300, 300, { kind: 'halftone', cell: 30, angle: 30 })
      expect(Math.abs(share(made) - v)).toBeLessThan(0.02)
    }
  })

  it('halftone: larger cells make fewer, larger dots for the same grey', () => {
    const runs = (cell: number): number => {
      const made = dither(flat(120, 120, 0.3), 120, 120, { kind: 'halftone', cell, angle: 0 })
      // count where a dot begins along the rows
      let n = 0
      for (let y = 0; y < 120; y++) for (let x = 1; x < 120; x++) if (made[y * 120 + x] === 1 && made[y * 120 + x - 1] === 0) n++
      return n
    }
    expect(runs(12)).toBeLessThan(runs(6))
  })

  it('refuses a picture that does not match its size', () => {
    expect(() => dither(new Float32Array(10), 4, 4, dots('floyd'))).toThrow()
  })

  it('writes a file of pure black and white, or of greys when no dots are asked for', () => {
    const ink = new Float32Array(50 * 50)
    for (let i = 0; i < ink.length; i++) ink[i] = (i % 50) / 49
    for (const kind of KINDS) {
      const pixels = filePixels(ink, 50, 50, dots(kind))
      expect(new Set(pixels)).toEqual(new Set([0, 255]))
    }
    const greys = filePixels(ink, 50, 50, null)
    expect(greys[0]).toBe(255)
    expect(greys[49]).toBe(0)
    expect(new Set(greys).size).toBeGreaterThan(40)
    expect(inked(filePixels(flat(10, 10, 1), 10, 10, null))).toBe(1)
    expect(inked(filePixels(flat(10, 10, 0), 10, 10, dots('floyd')))).toBe(0)
    expect(inked(greys)).toBeCloseTo(0.5, 2)
  })

  it('turns a warped image into black and white, and leaves what it does not cover clear', () => {
    const w = 40
    const h = 20
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4
        // the left half is a mid grey, the right half is not covered
        if (x < 20) data.set([128, 128, 128, 255], p)
      }
    }
    const out = ditherRgba(data, w, h, dots('floyd'))
    let black = 0
    let white = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4
        const [r, g, b, a] = out.subarray(p, p + 4)
        if (x >= 20) {
          expect(a).toBe(0)
          continue
        }
        expect(a).toBe(255)
        expect(r === g && g === b && (r === 0 || r === 255)).toBe(true)
        if (r === 0) black++
        else white++
      }
    }
    expect(black / (black + white)).toBeCloseTo(0.5, 1)
  })

  it('shows a large picture whole by averaging its dots', () => {
    const pixels = new Uint8Array(8 * 4)
    for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) pixels[y * 8 + x] = (x + y) & 1 ? 255 : 0
    const small = reduce(pixels, 8, 4, 2)
    expect(small.width).toBe(4)
    expect(small.height).toBe(2)
    for (const v of small.pixels) expect(v).toBe(128)
    expect(reduce(pixels, 8, 4, 1).pixels).toBe(pixels)
  })
})

describe('a PNG of greys', () => {
  /** The chunks of a PNG, by name. */
  function chunks(png: Uint8Array): Record<string, Uint8Array> {
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    const out: Record<string, Uint8Array> = {}
    let pos = 8
    while (pos + 12 <= png.length) {
      const len = view.getUint32(pos)
      out[String.fromCharCode(...png.subarray(pos + 4, pos + 8))] = png.subarray(pos + 8, pos + 8 + len)
      pos += 12 + len
    }
    return out
  }

  it('holds exactly the pixels it was given, at the size asked for', async () => {
    const width = 37
    const height = 11
    const pixels = new Uint8Array(width * height)
    for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919) % 2 === 0 ? 0 : 255
    pixels[5] = 77
    const png = await greyPng(pixels, width, height, 10)
    expect(isPng(png)).toBe(true)
    const parts = chunks(png)
    const header = new DataView(parts.IHDR.buffer, parts.IHDR.byteOffset, parts.IHDR.byteLength)
    expect(header.getUint32(0)).toBe(width)
    expect(header.getUint32(4)).toBe(height)
    expect([...parts.IHDR.subarray(8)]).toEqual([8, 0, 0, 0, 0])
    const rows = new Uint8Array(await new Response(new Blob([parts.IDAT as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
    expect(rows.length).toBe((width + 1) * height)
    for (let y = 0; y < height; y++) {
      expect(rows[y * (width + 1)]).toBe(0)
      expect([...rows.subarray(y * (width + 1) + 1, (y + 1) * (width + 1))]).toEqual([...pixels.subarray(y * width, (y + 1) * width)])
    }
    expect(parts.IEND.length).toBe(0)
  })

  it('says how many pixels go in a millimetre: 100 lines per cm is 254 to the inch', async () => {
    const png = await greyPng(new Uint8Array(4), 2, 2, 10)
    expect(getPngDpi(png)).toBeCloseTo(254, 6)
    expect(getPngDpi(await greyPng(new Uint8Array(4), 2, 2, 12))).toBeCloseTo(304.8, 6)
  })

  it('refuses pixels that do not match the size', async () => {
    await expect(greyPng(new Uint8Array(5), 2, 2, 10)).rejects.toThrow()
  })
})

describe('cropping', () => {
  it('keeps the whole photo when no shape is asked for', () => {
    expect(cropToShape(1.5, null)).toEqual(WHOLE)
  })

  it('takes the largest part of that shape from the middle', () => {
    // a square out of a photo that is 3 wide and 2 high
    const square = cropToShape(1.5, 1)
    expect(square.h).toBe(1)
    expect(square.w).toBeCloseTo(2 / 3, 9)
    expect(square.x).toBeCloseTo(1 / 6, 9)
    expect(shapeOfCrop(square, 1.5)).toBeCloseTo(1, 9)
    // a wide strip out of an upright photo
    const strip = cropToShape(0.75, 2)
    expect(strip.w).toBe(1)
    expect(strip.y).toBeCloseTo((1 - strip.h) / 2, 9)
    expect(shapeOfCrop(strip, 0.75)).toBeCloseTo(2, 9)
  })

  it('moves without leaving the photo', () => {
    const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
    expect(dragCrop(start, 'move', 0.1, -0.1)).toEqual({ x: 0.30000000000000004, y: 0.1, w: 0.5, h: 0.5 })
    expect(dragCrop(start, 'move', 5, 5)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 })
    expect(dragCrop(start, 'move', -5, -5)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 })
  })

  it('drags an edge and keeps the other three', () => {
    const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
    const east = dragCrop(start, 'e', 0.1, 0.3)
    expect(east.x).toBe(0.2)
    expect(east.w).toBeCloseTo(0.6, 9)
    expect(east.h).toBe(0.5)
    const north = dragCrop(start, 'n', 0.3, 0.1)
    expect(north.y).toBeCloseTo(0.3, 9)
    expect(north.h).toBeCloseTo(0.4, 9)
    expect(north.y + north.h).toBeCloseTo(0.7, 9)
    expect(north.w).toBe(0.5)
  })

  it('stops at the edge of the photo and at a least size', () => {
    const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
    const far = dragCrop(start, 'se', 9, 9)
    expect(far.x + far.w).toBeCloseTo(1, 9)
    expect(far.y + far.h).toBeCloseTo(1, 9)
    const tiny = dragCrop(start, 'se', -9, -9)
    expect(tiny.w).toBeCloseTo(LEAST_CROP, 9)
    expect(tiny.h).toBeCloseTo(LEAST_CROP, 9)
    const west = dragCrop(start, 'nw', 9, 9)
    expect(west.w).toBeCloseTo(LEAST_CROP, 9)
    expect(west.x + west.w).toBeCloseTo(0.7, 9)
    expect(west.y + west.h).toBeCloseTo(0.7, 9)
  })

  it('keeps a held shape when a corner is dragged', () => {
    const photo = 1.5
    const start = cropToShape(photo, 1)
    for (const [handle, dx, dy] of [
      ['se', -0.2, -0.05],
      ['nw', 0.1, 0.3],
      ['ne', -0.3, 0.2],
      ['sw', 0.15, -0.1],
      ['se', 4, 4],
      ['nw', -4, -4]
    ] as const) {
      const c = dragCrop(start, handle, dx, dy, 1, photo)
      expect(shapeOfCrop(c, photo)).toBeCloseTo(1, 9)
      expect(c.x).toBeGreaterThanOrEqual(-1e-12)
      expect(c.y).toBeGreaterThanOrEqual(-1e-12)
      expect(c.x + c.w).toBeLessThanOrEqual(1 + 1e-12)
      expect(c.y + c.h).toBeLessThanOrEqual(1 + 1e-12)
    }
    // the corner across from the dragged one stays put
    const c = dragCrop(start, 'se', -0.2, -0.2, 1, photo)
    expect(c.x).toBeCloseTo(start.x, 9)
    expect(c.y).toBeCloseTo(start.y, 9)
    expect(c.w).toBeLessThan(start.w)
  })

  it('does not let an edge be dragged while a shape is held', () => {
    const start = cropToShape(1.5, 1)
    expect(dragCrop(start, 'e', -0.2, 0, 1, 1.5)).toEqual(start)
  })
})
