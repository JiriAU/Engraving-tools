import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import type { Pt, Subpath } from '../src/renderer/src/core/bezier/cubic'
import { type QrMatrix, MAX_BYTES, encodeQr, wifiPayload } from '../src/renderer/src/core/qr/encode'
import { QUIET_ZONE, engravedCells, mergeCells, qrDocument, squareSize, wrapDegrees } from '../src/renderer/src/core/qr/outline'
import type { FlatPath } from '../src/renderer/src/core/svg/types'

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function corners(sp: Subpath): Pt[] {
  return [sp.start, ...sp.segs.map((s) => s.p)]
}

function signedArea(sp: Subpath): number {
  const p = corners(sp)
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}

/** Winding number of the outlines around a point (nonzero fill rule). */
function winding(subs: Subpath[], x: number, y: number): number {
  let w = 0
  for (const sp of subs) {
    const p = corners(sp)
    for (let i = 0; i < p.length; i++) {
      const a = p[i]
      const b = p[(i + 1) % p.length]
      if (a.y <= y !== b.y <= y) {
        const xAt = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
        if (xAt > x) w += b.y > a.y ? 1 : -1
      }
    }
  }
  return w
}

/** Which cells the outlines fill, sampled at each cell centre. */
function fillOf(subs: Subpath[], rows: number, cols: number): boolean[][] {
  const out: boolean[][] = []
  for (let r = 0; r < rows; r++) {
    const row: boolean[] = []
    for (let c = 0; c < cols; c++) row.push(winding(subs, c + 0.5, r + 0.5) !== 0)
    out.push(row)
  }
  return out
}

/** Draw the engraved shapes as a phone would see them and read the code back. */
function scan(qr: QrMatrix, engrave: 'squares' | 'background'): string | null {
  const doc = qrDocument(qr, engrave)
  const total = doc.artboard.width
  const filled = fillOf((doc.root.children[0] as FlatPath).subpaths, total, total)
  const k = 6
  const px = total * k
  const data = new Uint8ClampedArray(px * px * 4)
  // Engraved squares are dark on a light item; an engraved background is light on a dark item.
  const engraved = engrave === 'squares' ? 0 : 255
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const v = filled[Math.floor(y / k)][Math.floor(x / k)] ? engraved : 255 - engraved
      const i = (y * px + x) * 4
      data[i] = data[i + 1] = data[i + 2] = v
      data[i + 3] = 255
    }
  }
  return jsQR(data, px, px, { inversionAttempts: 'dontInvert' })?.data ?? null
}

describe('QR encoding', () => {
  it('makes the smallest code that holds the text', () => {
    const qr = encodeQr('HELLO', 'H')
    expect(qr.version).toBe(1)
    expect(qr.size).toBe(21)
    expect(qr.dark).toHaveLength(21)
    expect(encodeQr('https://example.com/a-longer-link-for-the-code', 'H').size).toBeGreaterThan(21)
  })

  it('draws the three corner markers and the timing line', () => {
    const { dark, size } = encodeQr('HELLO', 'H')
    for (const [r0, c0] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0]
    ]) {
      for (let i = 0; i < 7; i++) {
        expect(dark[r0][c0 + i]).toBe(true)
        expect(dark[r0 + 6][c0 + i]).toBe(true)
        expect(dark[r0 + i][c0]).toBe(true)
        expect(dark[r0 + i][c0 + 6]).toBe(true)
      }
      for (let i = 1; i < 6; i++) expect(dark[r0 + 1][c0 + i]).toBe(false)
      expect(dark[r0 + 3][c0 + 3]).toBe(true)
    }
    for (let i = 8; i < size - 8; i++) expect(dark[6][i]).toBe(i % 2 === 0)
  })

  it('needs fewer squares at lower error correction', () => {
    const text = 'https://example.com/some/page?with=a&query=string'
    expect(encodeQr(text, 'L').size).toBeLessThan(encodeQr(text, 'H').size)
  })

  it('refuses empty and oversized text with a readable message', () => {
    expect(() => encodeQr('', 'H')).toThrow(/Type something/)
    expect(() => encodeQr('x'.repeat(MAX_BYTES.H + 1), 'H')).toThrow(/too long/)
    expect(encodeQr('x'.repeat(MAX_BYTES.H), 'H').version).toBe(40)
  })
})

describe('Wi-Fi text', () => {
  it('follows the WIFI: format and escapes special characters', () => {
    expect(wifiPayload({ ssid: 'Workshop', password: 'laser123', security: 'WPA', hidden: false })).toBe('WIFI:T:WPA;S:Workshop;P:laser123;;')
    expect(wifiPayload({ ssid: 'My;Net', password: 'a:b,c"d\\e', security: 'WPA', hidden: true })).toBe(
      'WIFI:T:WPA;S:My\\;Net;P:a\\:b\\,c\\"d\\\\e;H:true;;'
    )
    expect(wifiPayload({ ssid: 'Guest', password: 'ignored', security: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:Guest;;')
  })
})

describe('merging squares into outlines', () => {
  it('turns one cell into a square and a row into one rectangle', () => {
    const one = mergeCells([[true]])
    expect(one).toHaveLength(1)
    expect(corners(one[0])).toHaveLength(4)
    expect(signedArea(one[0])).toBeCloseTo(1, 12)
    const row = mergeCells([[true, true, true]])
    expect(row).toHaveLength(1)
    expect(corners(row[0])).toHaveLength(4)
    expect(signedArea(row[0])).toBeCloseTo(3, 12)
  })

  it('keeps cells that touch only at a corner apart', () => {
    for (const grid of [
      [
        [true, false],
        [false, true]
      ],
      [
        [false, true],
        [true, false]
      ]
    ]) {
      const subs = mergeCells(grid)
      expect(subs).toHaveLength(2)
      for (const sp of subs) expect(signedArea(sp)).toBeCloseTo(1, 12)
    }
  })

  it('draws a hole the other way round', () => {
    const ring = [
      [true, true, true],
      [true, false, true],
      [true, true, true]
    ]
    const areas = mergeCells(ring)
      .map(signedArea)
      .sort((a, b) => a - b)
    expect(areas).toEqual([-1, 9])
  })

  it('fills exactly the given cells on random grids', () => {
    const r = rng(11)
    for (let n = 0; n < 40; n++) {
      const rows = 1 + Math.floor(r() * 14)
      const cols = 1 + Math.floor(r() * 14)
      const density = 0.2 + 0.6 * r()
      const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => r() < density))
      const subs = mergeCells(grid)
      expect(fillOf(subs, rows, cols)).toEqual(grid)
      const count = grid.flat().filter(Boolean).length
      expect(subs.reduce((a, sp) => a + signedArea(sp), 0)).toBeCloseTo(count, 9)
      for (const sp of subs) {
        const p = corners(sp)
        for (let i = 0; i < p.length; i++) {
          const a = p[i]
          const b = p[(i + 1) % p.length]
          const c = p[(i + 2) % p.length]
          // every edge is horizontal or vertical, and every corner is a real turn
          expect(a.x === b.x || a.y === b.y).toBe(true)
          expect((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)).not.toBe(0)
        }
      }
    }
  })
})

describe('QR artwork', () => {
  const link = 'https://example.com/tumblers?id=42'
  const wifi = wifiPayload({ ssid: 'Workshop', password: 'p;a:ss', security: 'WPA', hidden: false })

  it('includes the empty border in the artboard', () => {
    const qr = encodeQr(link, 'H')
    const doc = qrDocument(qr, 'squares')
    expect(doc.artboard).toEqual({ x: 0, y: 0, width: qr.size + 2 * QUIET_ZONE, height: qr.size + 2 * QUIET_ZONE })
    expect(squareSize(qr, 30)).toBeCloseTo(30 / (qr.size + 8), 12)
  })

  it('measures how far round the tumbler a code reaches', () => {
    // a quarter of the circumference is a quarter turn
    expect(wrapDegrees((Math.PI * 80) / 4, 80)).toBeCloseTo(90, 12)
  })

  it('is far fewer shapes than squares', () => {
    const qr = encodeQr(link, 'H')
    const squares = qr.dark.flat().filter(Boolean).length
    const shapes = (qrDocument(qr, 'squares').root.children[0] as FlatPath).subpaths.length
    expect(shapes).toBeLessThan(squares / 3)
  })

  it('engraves the border too when the background is engraved', () => {
    const qr = encodeQr('HELLO', 'H')
    const cells = engravedCells(qr, 'background')
    expect(cells[0].every(Boolean)).toBe(true)
    expect(cells[QUIET_ZONE][QUIET_ZONE]).toBe(false)
    expect(engravedCells(qr, 'squares')[0].some(Boolean)).toBe(false)
  })

  it('scans back to the same text, engraved either way', () => {
    for (const text of [link, wifi, 'Grüße vom Laser ☕ 東京']) {
      for (const level of ['L', 'H'] as const) {
        const qr = encodeQr(text, level)
        expect(scan(qr, 'squares')).toBe(text)
        expect(scan(qr, 'background')).toBe(text)
      }
    }
  })
})
