import { describe, expect, it } from 'vitest'
import type { LayoutInput } from '../src/renderer/src/core/geometry'
import { computeLayout } from '../src/renderer/src/core/geometry'
import { getPngDpi, isPng, setPngDpi } from '../src/renderer/src/core/raster/png'
import { type RasterJob, warpRaster } from '../src/renderer/src/core/raster/warp'
import { PATTERN } from './patternInput'

function checker(w: number, h: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      const on = ((x >> 2) + (y >> 2)) % 2 === 0
      d[o] = on ? 200 : 30
      d[o + 1] = on ? 100 : 60
      d[o + 2] = on ? 50 : 90
      d[o + 3] = 255
    }
  }
  return d
}

// A cylinder engraved at its own diameter: the warp is the identity.
const identity: LayoutInput = {
  profilePoints: [
    { z: 0, d: 80 },
    { z: 150, d: 80 }
  ],
  variant: 'logo',
  logo: { width: 40, height: 30, top: 20, mapping: 'level' },
  pattern: PATTERN,
  continuous: { top: 10, bottom: 10, mapping: 'conformal', trueAt: 1, seamAdjust: 0 },
  machine: { dRefMode: 'custom', dRefCustom: 80, dRefAt: 0, tiltMode: 'none', tiltCustomDeg: 0 }
}

describe('raster warp', () => {
  it('turns the warped image into dots last, when dots are asked for', () => {
    const w = 60
    const h = 40
    // a mid grey with a clear strip down its right side
    const src = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < 50; x++) src.set([128, 128, 128, 255], (y * w + x) * 4)
    const job: RasterJob = {
      layout: { ...identity, logo: { ...identity.logo, width: 60, height: 40 } },
      src,
      srcWidth: w,
      srcHeight: h,
      designToSrc: [1, 0, 0, 1, 0, 0],
      outWidth: w,
      outHeight: h,
      pixelToOut: [1, 0, 0, 1, -30, 0],
      supersample: 1
    }
    const greys = warpRaster(job)
    expect(greys.data[(10 * w + 10) * 4]).toBe(128)
    const out = warpRaster({ ...job, dots: { kind: 'floyd', cell: 4, angle: 45 } })
    let black = 0
    let white = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4
        const [r, g, b, a] = out.data.subarray(p, p + 4)
        if (x >= 51) {
          // what the image does not cover stays clear
          expect(a).toBe(0)
        } else if (x < 49) {
          expect(a).toBe(255)
          expect(r === g && g === b && (r === 0 || r === 255)).toBe(true)
          if (r === 0) black++
          else white++
        }
      }
    }
    expect(black / (black + white)).toBeCloseTo(0.5, 1)
  })

  it('reproduces the image when nothing needs correcting', () => {
    const w = 40
    const h = 30
    const src = checker(w, h)
    // one pixel per millimetre; output starts at u = -20, v = 0
    const job: RasterJob = {
      layout: identity,
      src,
      srcWidth: w,
      srcHeight: h,
      designToSrc: [1, 0, 0, 1, 0, 0],
      outWidth: w,
      outHeight: h,
      pixelToOut: [1, 0, 0, 1, -20, 0],
      supersample: 1
    }
    const out = warpRaster(job)
    let worst = 0
    for (let i = 0; i < src.length; i++) worst = Math.max(worst, Math.abs(out.data[i] - src[i]))
    expect(worst).toBeLessThanOrEqual(1)
  })

  it('moves a dot to where the warp map says', () => {
    const input: LayoutInput = {
      ...identity,
      profilePoints: [
        { z: 0, d: 90 },
        { z: 200, d: 70 }
      ],
      logo: { width: 80, height: 60, top: 40, mapping: 'level' },
      machine: { dRefMode: 'large', dRefCustom: 80, dRefAt: 0, tiltMode: 'auto', tiltCustomDeg: 0 }
    }
    const layout = computeLayout(input)
    const scale = 4 // source and output pixels per millimetre
    const sw = 80 * scale
    const sh = 60 * scale
    const src = new Uint8ClampedArray(sw * sh * 4)
    // a white dot at design (70, 50) mm, 1 mm across, on transparent
    for (let y = 198; y < 202; y++) {
      for (let x = 278; x < 282; x++) {
        const o = (y * sw + x) * 4
        src[o] = src[o + 1] = src[o + 2] = src[o + 3] = 255
      }
    }
    const b = layout.bounds
    const ow = Math.ceil((b.uMax - b.uMin) * scale)
    const oh = Math.ceil((b.vMax - b.vMin) * scale)
    const out = warpRaster({
      layout: input,
      src,
      srcWidth: sw,
      srcHeight: sh,
      designToSrc: [scale, 0, 0, scale, 0, 0],
      outWidth: ow,
      outHeight: oh,
      pixelToOut: [1 / scale, 0, 0, 1 / scale, b.uMin, b.vMin],
      supersample: 2
    })
    // centre of mass of the output dot
    let sx = 0
    let sy = 0
    let sa = 0
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        const a = out.data[(y * ow + x) * 4 + 3]
        sx += (x + 0.5) * a
        sy += (y + 0.5) * a
        sa += a
      }
    }
    expect(sa).toBeGreaterThan(0)
    const expected = layout.map.eval(70, 50)
    expect(sx / sa / scale + b.uMin).toBeCloseTo(expected.u, 1)
    expect(sy / sa / scale + b.vMin).toBeCloseTo(expected.v, 1)
    // colour of partly covered pixels stays white: no dark fringe from the transparent surround
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] > 8) expect(out.data[i]).toBeGreaterThan(250)
    }
  })

  it('leaves everything outside the artwork transparent', () => {
    const out = warpRaster({
      layout: identity,
      src: checker(40, 30),
      srcWidth: 40,
      srcHeight: 30,
      designToSrc: [1, 0, 0, 1, 0, 0],
      outWidth: 60,
      outHeight: 30,
      // output canvas 10 mm wider on each side than the artwork
      pixelToOut: [1, 0, 0, 1, -30, 0],
      supersample: 1
    })
    expect(out.data[3]).toBe(0)
    expect(out.data[(15 * 60 + 5) * 4 + 3]).toBe(0)
    expect(out.data[(15 * 60 + 30) * 4 + 3]).toBe(255)
    expect(out.data[(15 * 60 + 55) * 4 + 3]).toBe(0)
  })
})

describe('raster warp of one copy of a pattern', () => {
  // A cylinder whose circumference is exactly 240 mm, engraved at its own diameter.
  const D = 240 / Math.PI
  const points = [
    { z: 0, d: D },
    { z: 150, d: D }
  ]
  const spec = { kind: 'level' as const, profilePoints: points, dRef: D, tilt: 0, sTop: 20, width: 40, height: 30 }

  it('puts the image where the copy is', () => {
    const src = checker(40, 30)
    const out = warpRaster({
      target: { map: { ...spec, du: 55, dv: 12, dPhi: 110 / D }, clip: null },
      src,
      srcWidth: 40,
      srcHeight: 30,
      designToSrc: [1, 0, 0, 1, 0, 0],
      outWidth: 40,
      outHeight: 30,
      // the copy's rectangle starts at u = 55 - 20, v = 12
      pixelToOut: [1, 0, 0, 1, 35, 12],
      supersample: 1
    })
    let worst = 0
    for (let i = 0; i < src.length; i++) worst = Math.max(worst, Math.abs(out.data[i] - src[i]))
    expect(worst).toBeLessThanOrEqual(1)
  })

  it('shows each half of a copy on the seam once', () => {
    const clip = { uMin: -120, uMax: 120, vMin: 0, vMax: 150 }
    const src = checker(40, 30)
    const half = (du: number): Uint8ClampedArray =>
      warpRaster({
        target: { map: { ...spec, du, dv: 0, dPhi: (2 * du) / D }, clip },
        src,
        srcWidth: 40,
        srcHeight: 30,
        designToSrc: [1, 0, 0, 1, 0, 0],
        outWidth: 240,
        outHeight: 30,
        pixelToOut: [1, 0, 0, 1, -120, 0],
        supersample: 1
      }).data
    // the copy is centred on the seam: once at +120 and once a turn back at -120
    const right = half(120)
    const left = half(-120)
    const alpha = (data: Uint8ClampedArray, x: number): number => data[(15 * 240 + x) * 4 + 3]
    // right end of the file holds the left half of the image, left end the right half
    expect(alpha(right, 239)).toBe(255)
    expect(alpha(right, 220)).toBe(255)
    expect(alpha(right, 219)).toBe(0)
    expect(alpha(right, 0)).toBe(0)
    expect(alpha(left, 0)).toBe(255)
    expect(alpha(left, 19)).toBe(255)
    expect(alpha(left, 20)).toBe(0)
    let covered = 0
    for (let i = 3; i < right.length; i += 4) covered += right[i] + left[i]
    expect(covered).toBe(40 * 30 * 255)
    // source column 19 is the last one before the seam, column 20 the first after it
    expect(right[(15 * 240 + 239) * 4]).toBe(src[(15 * 40 + 19) * 4])
    expect(left[(15 * 240 + 0) * 4]).toBe(src[(15 * 40 + 20) * 4])
  })

  it('needs a layout or a map', () => {
    expect(() =>
      warpRaster({ src: checker(4, 4), srcWidth: 4, srcHeight: 4, designToSrc: [1, 0, 0, 1, 0, 0], outWidth: 4, outHeight: 4, pixelToOut: [1, 0, 0, 1, 0, 0], supersample: 1 })
    ).toThrow()
  })
})

/** Smallest valid PNG: one grey pixel. */
function tinyPng(): Uint8Array {
  const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const crc = (bytes: number[]): number => {
    let c = 0xffffffff
    for (const b of bytes) {
      c ^= b
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: number[]): number[] => {
    const body = [...type].map((ch) => ch.charCodeAt(0)).concat(data)
    return [...u32(data.length), ...body, ...u32(crc(body))]
  }
  const ihdr = [...u32(1), ...u32(1), 8, 0, 0, 0, 0]
  // one scanline (filter 0, grey 128) as an uncompressed deflate block with its checksum
  const idat = [0x78, 0x01, 0x01, 0x02, 0x00, 0xfd, 0xff, 0x00, 0x80, 0x00, 0x82, 0x00, 0x81]
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk('IHDR', ihdr),
    ...chunk('IDAT', idat),
    ...chunk('IEND', [])
  ])
}

describe('PNG resolution', () => {
  it('writes and replaces the physical size', () => {
    const png = tinyPng()
    expect(isPng(png)).toBe(true)
    expect(getPngDpi(png)).toBeNull()
    const at300 = setPngDpi(png, 300)
    expect(getPngDpi(at300)).toBeCloseTo(300, 0)
    // the chunk goes straight after the header chunk
    expect(String.fromCharCode(...at300.subarray(37, 41))).toBe('pHYs')
    const at254 = setPngDpi(at300, 254)
    expect(getPngDpi(at254)).toBeCloseTo(254, 0)
    expect(at254.length).toBe(at300.length)
  })

  it('refuses other formats', () => {
    expect(() => setPngDpi(Uint8Array.from([1, 2, 3]), 300)).toThrow()
  })
})
