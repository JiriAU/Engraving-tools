import { describe, expect, it } from 'vitest'
import { regionArea } from '../src/renderer/src/core/shape/region'
import { type Pt, evalCubic } from '../src/renderer/src/core/bezier/cubic'

/** Signed area: the sign says which way the ring runs. */
function ringArea(r: Pt[]): number {
  return r.reduce((a, p, i) => a + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0) / 2
}
import { despeckle, otsu, quantize, trace, traceSize } from '../src/renderer/src/core/trace/trace'

/** A picture drawn by a function of the pixel: [r, g, b] or [r, g, b, a]. */
function picture(width: number, height: number, at: (x: number, y: number) => number[]): { data: Uint8ClampedArray; width: number; height: number } {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = at(x, y)
      data.set([c[0], c[1], c[2], c[3] ?? 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]

describe('image trace', () => {
  it('traces a square with a hole as an outside and a hole', () => {
    const img = picture(12, 12, (x, y) => (x >= 2 && x < 10 && y >= 2 && y < 10 && !(x >= 5 && x < 7 && y >= 5 && y < 7) ? BLACK : WHITE))
    const t = trace(img, { mode: 'bw', threshold: 0.5, invert: false, colours: 2, dropBackground: true, width: 12, speckle: 0, smoothing: 0, tolerance: 0.01 })
    const region = t.layers[0].region
    expect(region).toHaveLength(2)
    const signs = region.map((r) => Math.sign(ringArea(r)))
    expect(signs[0]).toBe(-signs[1])
    // the corners are cut off by half a pixel each way, which takes from the outside and adds round the hole
    expect(regionArea(region)).toBeCloseTo(64 - 4, 6)
  })

  it('removes specks and fills pinholes, keeping what is large enough', () => {
    const w = 20
    const labels = new Uint8Array(w * w)
    labels[3 * w + 3] = 1 // a speck
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) labels[y * w + x] = 1
    labels[11 * w + 11] = 0 // a pinhole
    const removed = despeckle(labels, w, w, 4)
    expect(removed).toBe(2)
    expect(labels[3 * w + 3]).toBe(0)
    expect(labels[11 * w + 11]).toBe(1)
    expect(labels.reduce((a, b) => a + b, 0)).toBe(64)
  })

  it('finds the threshold between two greys', () => {
    const grey = new Float32Array(200)
    for (let i = 0; i < 200; i++) grey[i] = i < 100 ? 0.2 : 0.8
    const t = otsu(grey)
    expect(t).toBeGreaterThan(0.45)
    expect(t).toBeLessThan(0.55)
  })

  it('finds the main colours of a picture', () => {
    const img = picture(30, 10, (x) => (x < 10 ? [255, 0, 0] : x < 20 ? [0, 0, 255] : WHITE))
    const rgb = new Float32Array(300 * 3)
    for (let i = 0; i < 300; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = img.data[i * 4 + c]
    const { labels, palette } = quantize(rgb, 3)
    const found = palette.map((p) => p.map(Math.round).join(',')).sort()
    expect(found).toEqual(['0,0,255', '255,0,0', '255,255,255'])
    expect(labels[0]).not.toBe(labels[15])
  })

  it('traces a black disc on white as one smooth round outline of the right size', () => {
    const r = 40
    const img = picture(100, 100, (x, y) => (Math.hypot(x + 0.5 - 50, y + 0.5 - 50) < r ? BLACK : WHITE))
    const t = trace(img, { mode: 'bw', threshold: null, invert: false, colours: 2, dropBackground: true, width: 100, speckle: 0.5, smoothing: 1, tolerance: 0.05 })
    expect(t.layers).toHaveLength(1)
    expect(t.height).toBeCloseTo(100, 6)
    expect(t.layers[0].area).toBeGreaterThan(Math.PI * r * r * 0.97)
    expect(t.layers[0].area).toBeLessThan(Math.PI * r * r * 1.03)
    // curves, not the hundreds of pixel steps round it
    expect(t.layers[0].subpaths).toHaveLength(1)
    expect(t.layers[0].subpaths[0].segs.length).toBeLessThan(150)
  })

  it('puts the edge where a soft edge says, between pixels', () => {
    // a square whose edges are half covered pixels: the line runs through their middle
    const img = picture(10, 10, (x, y) => {
      const inX = x >= 2 && x < 8
      const inY = y >= 2 && y < 8
      const edgeX = x === 1 || x === 8
      const edgeY = y === 1 || y === 8
      if (inX && inY) return BLACK
      if ((edgeX && inY) || (edgeY && inX)) return [128, 128, 128]
      return WHITE
    })
    const t = trace(img, { mode: 'bw', threshold: 0.5, invert: false, colours: 2, dropBackground: true, width: 10, speckle: 0, smoothing: 0, tolerance: 0.01 })
    const ring = t.layers[0].region[0]
    const xs = ring.map((p) => p.x)
    expect(Math.min(...xs)).toBeCloseTo(1.5, 1)
    expect(Math.max(...xs)).toBeCloseTo(8.5, 1)
  })

  it('traces the light parts when asked, and treats see-through as white', () => {
    const img = picture(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? BLACK : [0, 0, 0, 0]))
    const dark = trace(img, { mode: 'bw', threshold: 0.5, invert: false, colours: 2, dropBackground: true, width: 20, speckle: 0, smoothing: 0, tolerance: 0.01 })
    expect(dark.layers[0].area).toBeCloseTo(99.5, 6)
    const light = trace(img, { mode: 'bw', threshold: 0.5, invert: true, colours: 2, dropBackground: true, width: 20, speckle: 0, smoothing: 0, tolerance: 0.01 })
    // out to the edge of the picture, less the cut corners of the hole
    expect(light.layers[0].area).toBeCloseTo(300.5, 6)
  })

  it('gives one layer a colour and leaves out the background', () => {
    const img = picture(60, 30, (x, y) => (y < 5 || y >= 25 || x < 5 || x >= 55 ? WHITE : x < 30 ? [220, 30, 30] : [30, 60, 200]))
    const t = trace(img, { mode: 'colours', threshold: null, invert: false, colours: 3, dropBackground: true, width: 60, speckle: 1, smoothing: 0, tolerance: 0.01 })
    expect(t.layers).toHaveLength(2)
    for (const l of t.layers) expect(l.area).toBeGreaterThan(495)
    for (const l of t.layers) expect(l.area).toBeLessThan(505)
    const kept = trace(img, { mode: 'colours', threshold: null, invert: false, colours: 3, dropBackground: false, width: 60, speckle: 1, smoothing: 0, tolerance: 0.01 })
    expect(kept.layers).toHaveLength(3)
    expect(kept.layers[0].color).toBe('#ffffff')
  })

  it('keeps a soft edge smooth in colours, even with a colour between the two in the middle', () => {
    // a black disc on white, with a mid blue patch: the grey edge pixels are nearer blue than either side
    const W = 200
    const img = picture(W, W, (x, y) => {
      if (x < 30 && y < 30) return [40, 90, 150]
      let cov = 0
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) cov += Math.hypot(x + (a + 0.5) / 4 - 110, y + (b + 0.5) / 4 - 110) < 70.3 ? 1 : 0
      const v = 255 - (cov / 16) * 255
      return [v, v, v]
    })
    const t = trace(img, { mode: 'colours', threshold: null, invert: false, colours: 3, dropBackground: true, width: W, speckle: 0.5, smoothing: 1, tolerance: 0.05 })
    const disc = t.layers.find((l) => l.color === '#000000')!
    const sp = disc.subpaths[0]
    let p = sp.start
    let lo = Infinity
    let hi = -Infinity
    for (const s of sp.segs) {
      for (let k = 0; k <= 10; k++) {
        const q = evalCubic([p, s.c1, s.c2, s.p], k / 10)
        const d = Math.hypot(q.x - 110, q.y - 110)
        lo = Math.min(lo, d)
        hi = Math.max(hi, d)
      }
      p = s.p
    }
    expect(hi - lo).toBeLessThan(0.25)
  })

  it('says so when nothing is dark', () => {
    const img = picture(10, 10, () => WHITE)
    const t = trace(img, { mode: 'bw', threshold: 0.5, invert: false, colours: 2, dropBackground: true, width: 10, speckle: 0, smoothing: 1, tolerance: 0.05 })
    expect(t.layers).toEqual([])
    expect(t.warnings[0]).toMatch(/Nothing is dark/)
  })

  it('works at a chosen detail', () => {
    expect(traceSize(4000, 2000, 1000)).toEqual({ width: 1000, height: 500 })
    expect(traceSize(300, 200, 1000)).toEqual({ width: 300, height: 200 })
  })
})
