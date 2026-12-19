/**
 * Image trace: a picture (a logo sent as a JPG or PNG) turned into clean outlines.
 *
 * The picture is first reduced to a few flat colours: black and white by a
 * threshold, or the main colours by k-means. Specks smaller than a set area
 * join whatever is around them. Each colour's area is then found with marching
 * squares, between pixel centres: in black and white on the greys themselves,
 * so the soft edge of a logo gives its true line, not pixel steps. Smoothing
 * blurs first; fitCurves turns the result into curves. Everything is the app's
 * own code; no part of Potrace is used.
 */

import type { Subpath } from '../bezier/cubic'
import { blur } from '../raster/grey'
import { hash01 } from '../random'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, overlap, regionArea } from '../shape/region'
import { contourRegion } from '../topo/topo'

export interface TraceImage {
  /** RGBA, 4 bytes a pixel, rows from the top */
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

export type TraceMode = 'bw' | 'colours'

export interface TraceOptions {
  mode: TraceMode
  /** black and white: where dark ends, 0..1 of the brightness; null finds it from the picture */
  threshold: number | null
  /** black and white: trace the light parts instead of the dark */
  invert: boolean
  /** colours: how many colours to keep, the background among them */
  colours: number
  /** colours: leave out the colour around the edge of the picture */
  dropBackground: boolean
  /** width of the traced drawing in mm; the height follows the picture */
  width: number
  /** specks and holes smaller than this many mm² are removed */
  speckle: number
  /** how much the outline is smoothed, in pixels: 0 follows the picture as it is */
  smoothing: number
  /** how far a curve may stray from the smoothed outline, in mm */
  tolerance: number
}

export const TRACE_DEFAULTS: TraceOptions = {
  mode: 'bw',
  threshold: null,
  invert: false,
  colours: 4,
  dropBackground: true,
  width: 100,
  speckle: 0.5,
  smoothing: 1,
  tolerance: 0.05
}

export const MOST_COLOURS = 8

export interface TraceLayer {
  /** the colour this layer was found in, #rrggbb */
  color: string
  region: Region
  subpaths: Subpath[]
  /** mm² */
  area: number
}

export interface Traced {
  width: number
  height: number
  /** from the most covered colour to the least; the background is left out when asked */
  layers: TraceLayer[]
  /** the threshold used, for black and white */
  threshold: number | null
  /** specks removed */
  removed: number
  warnings: string[]
}

function hex(c: [number, number, number]): string {
  return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

/** The picture on white, as RGB floats: a clear part of a PNG is paper, not black. */
function onWhite(img: TraceImage): Float32Array {
  const n = img.width * img.height
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const a = img.data[i * 4 + 3] / 255
    for (let c = 0; c < 3; c++) out[i * 3 + c] = img.data[i * 4 + c] * a + 255 * (1 - a)
  }
  return out
}

/** Brightness 0..1 of every pixel. */
function brightness(rgb: Float32Array): Float32Array {
  const n = rgb.length / 3
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255
  return out
}

/** Otsu's threshold: the brightness that splits the picture into two groups as distinct as can be. */
export function otsu(grey: Float32Array): number {
  const bins = new Float64Array(256)
  for (const v of grey) bins[Math.min(255, Math.max(0, Math.round(v * 255)))]++
  const total = grey.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * bins[i]
  let sumB = 0
  let wB = 0
  let best = 0
  // every split between two greys with nothing between them is as good: the middle of that run is taken
  let first = 127
  let last = 127
  for (let i = 0; i < 256; i++) {
    wB += bins[i]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += i * bins[i]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > best * (1 + 1e-9)) {
      best = between
      first = i
      last = i
    } else if (between >= best * (1 - 1e-9)) last = i
  }
  return ((first + last) / 2 + 0.5) / 255
}

/**
 * The main colours by k-means, started the k-means++ way with repeatable random numbers.
 * Returns the colour of every pixel as an index into the palette.
 */
export function quantize(rgb: Float32Array, k: number, seed = 1, use?: Uint8Array): { labels: Uint8Array; palette: [number, number, number][] } {
  const n = rgb.length / 3
  // a sample is enough to find the colours; every pixel is sorted afterwards
  const pool: number[] = []
  for (let i = 0; i < n; i++) if (!use || use[i]) pool.push(i)
  if (pool.length < k) for (let i = 0; i < n; i++) pool.push(i)
  const step = Math.max(1, Math.floor(pool.length / 20000))
  const sample: number[] = []
  for (let i = 0; i < pool.length; i += step) sample.push(pool[i])
  const dist = (i: number, c: [number, number, number]): number => {
    const r = rgb[i * 3] - c[0]
    const g = rgb[i * 3 + 1] - c[1]
    const b = rgb[i * 3 + 2] - c[2]
    return r * r + g * g + b * b
  }
  const at = (i: number): [number, number, number] => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]
  const centres: [number, number, number][] = [at(sample[Math.floor(hash01(seed, 0, 0) * sample.length)])]
  const near = sample.map((i) => dist(i, centres[0]))
  while (centres.length < k) {
    const total = near.reduce((a, b) => a + b, 0)
    if (total <= 0) break
    let pick = hash01(seed, centres.length, 1) * total
    let j = 0
    while (j < near.length - 1 && pick > near[j]) pick -= near[j++]
    centres.push(at(sample[j]))
    for (let s = 0; s < sample.length; s++) near[s] = Math.min(near[s], dist(sample[s], centres[centres.length - 1]))
  }
  const nearest = (i: number): number => {
    let best = 0
    let bestD = Infinity
    for (let c = 0; c < centres.length; c++) {
      const d = dist(i, centres[c])
      if (d < bestD) {
        bestD = d
        best = c
      }
    }
    return best
  }
  for (let round = 0; round < 15; round++) {
    const sums = centres.map(() => [0, 0, 0, 0])
    for (const i of sample) {
      const c = nearest(i)
      sums[c][0] += rgb[i * 3]
      sums[c][1] += rgb[i * 3 + 1]
      sums[c][2] += rgb[i * 3 + 2]
      sums[c][3]++
    }
    let moved = 0
    sums.forEach((s, c) => {
      if (s[3] === 0) return
      const next: [number, number, number] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]
      moved = Math.max(moved, Math.hypot(next[0] - centres[c][0], next[1] - centres[c][1], next[2] - centres[c][2]))
      centres[c] = next
    })
    if (moved < 0.5) break
  }
  const labels = new Uint8Array(n)
  for (let i = 0; i < n; i++) labels[i] = nearest(i)
  return { labels, palette: centres }
}

/** Pixels that differ little from the four next to them: inside an area of one colour, not on an edge. */
function flatPixels(rgb: Float32Array, width: number, height: number): Uint8Array {
  const flat = new Uint8Array(width * height)
  const far = (i: number, j: number): boolean => Math.abs(rgb[i * 3] - rgb[j * 3]) + Math.abs(rgb[i * 3 + 1] - rgb[j * 3 + 1]) + Math.abs(rgb[i * 3 + 2] - rgb[j * 3 + 2]) > 45
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      flat[i] = (x > 0 && far(i, i - 1)) || (x < width - 1 && far(i, i + 1)) || (y > 0 && far(i, i - width)) || (y < height - 1 && far(i, i + width)) ? 0 : 1
    }
  }
  return flat
}

/**
 * A pixel on an edge takes the nearest of the colours of the flat areas close by (two pixels
 * each way), so a soft edge between black and white is never given a blue that lies between them.
 */
function edgesBetween(labels: Uint8Array, rgb: Float32Array, flat: Uint8Array, palette: [number, number, number][], width: number, height: number): void {
  const next = labels.slice()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (flat[i]) continue
      let near = 0
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
          const j = yy * width + xx
          if (flat[j]) near |= 1 << labels[j]
        }
      }
      if (near === 0) continue
      let best = labels[i]
      let bestD = Infinity
      for (let c = 0; c < palette.length; c++) {
        if (!(near & (1 << c))) continue
        const d = (rgb[i * 3] - palette[c][0]) ** 2 + (rgb[i * 3 + 1] - palette[c][1]) ** 2 + (rgb[i * 3 + 2] - palette[c][2]) ** 2
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      next[i] = best
    }
  }
  labels.set(next)
}

/**
 * Areas of one label smaller than `least` pixels take the label most common around them.
 * Repeats until nothing changes, so a speck inside a speck goes too. Returns how many went.
 */
export function despeckle(labels: Uint8Array, width: number, height: number, least: number): number {
  if (least <= 1) return 0
  let removed = 0
  const seen = new Int32Array(labels.length)
  const stack: number[] = []
  const members: number[] = []
  for (let pass = 1; pass <= 4; pass++) {
    let changed = 0
    seen.fill(0)
    for (let start = 0; start < labels.length; start++) {
      if (seen[start]) continue
      const label = labels[start]
      members.length = 0
      stack.length = 0
      stack.push(start)
      seen[start] = 1
      const around = new Map<number, number>()
      while (stack.length > 0) {
        const p = stack.pop() as number
        members.push(p)
        const x = p % width
        const y = (p - x) / width
        const look = (q: number): void => {
          if (labels[q] === label) {
            if (!seen[q]) {
              seen[q] = 1
              stack.push(q)
            }
          } else around.set(labels[q], (around.get(labels[q]) ?? 0) + 1)
        }
        if (x > 0) look(p - 1)
        if (x < width - 1) look(p + 1)
        if (y > 0) look(p - width)
        if (y < height - 1) look(p + width)
      }
      if (members.length >= least || around.size === 0) continue
      let to = label
      let most = -1
      for (const [l, count] of around) {
        if (count > most) {
          most = count
          to = l
        }
      }
      for (const p of members) labels[p] = to
      changed++
    }
    removed += changed
    if (changed === 0) break
  }
  return removed
}

/**
 * The area where `values` is at or above `level`, in mm, with the edges found between
 * pixel centres (marching squares), so a smooth edge in the picture stays smooth.
 */
function areaOf(values: Float32Array, width: number, height: number, level: number, mmPerPixel: number): Region {
  // the edge pixels are repeated once all round, so what reaches the edge runs on past it and is then cut off there
  const W = width + 2
  const H = height + 2
  const padded = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const sy = Math.min(height - 1, Math.max(0, y - 1))
    for (let x = 0; x < W; x++) padded[y * W + x] = values[sy * width + Math.min(width - 1, Math.max(0, x - 1))]
  }
  const region = contourRegion(padded, W, H, level, (W - 1) * mmPerPixel, (H - 1) * mmPerPixel)
  const shift = -mmPerPixel / 2
  const moved = region.map((ring) => ring.map((p) => ({ x: p.x + shift, y: p.y + shift })))
  const w = width * mmPerPixel
  const h = height * mmPerPixel
  return overlap(moved, [
    [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h }
    ]
  ])
}

/** The label most common along the edge of the picture. */
function borderLabel(labels: Uint8Array, width: number, height: number): number {
  const counts = new Map<number, number>()
  const add = (i: number): void => {
    counts.set(labels[i], (counts.get(labels[i]) ?? 0) + 1)
  }
  for (let x = 0; x < width; x++) {
    add(x)
    add((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    add(y * width)
    add(y * width + width - 1)
  }
  let best = 0
  let most = -1
  for (const [l, c] of counts) {
    if (c > most) {
      most = c
      best = l
    }
  }
  return best
}

/** The picture traced into one region a colour. */
export function trace(img: TraceImage, raw: TraceOptions): Traced {
  const o = { ...TRACE_DEFAULTS, ...raw }
  const { width, height } = img
  if (!(width > 1 && height > 1)) throw new Error('The picture is too small to trace.')
  if (!(o.width > 0)) throw new Error('Give the drawing a width.')
  const mmPerPixel = o.width / width
  const heightMm = height * mmPerPixel
  const rgb = onWhite(img)
  const warnings: string[] = []

  let labels: Uint8Array
  let palette: [number, number, number][]
  let wanted: number[]
  let threshold: number | null = null
  if (o.mode === 'bw') {
    const grey = brightness(rgb)
    threshold = o.threshold ?? otsu(grey)
    labels = new Uint8Array(grey.length)
    for (let i = 0; i < grey.length; i++) labels[i] = (grey[i] < threshold) !== o.invert ? 1 : 0
    palette = [
      [255, 255, 255],
      [0, 0, 0]
    ]
    wanted = [1]
  } else {
    const k = Math.round(Math.min(MOST_COLOURS, Math.max(2, o.colours)))
    // the colours are found from flat parts only: the soft edge between two colours would
    // otherwise become a colour of its own, or join a third colour that happens to lie between them
    const flat = flatPixels(rgb, width, height)
    ;({ labels, palette } = quantize(rgb, k, 1, flat))
    edgesBetween(labels, rgb, flat, palette, width, height)
    wanted = palette.map((_, i) => i)
  }

  const least = o.speckle / (mmPerPixel * mmPerPixel)
  const removed = despeckle(labels, width, height, least)

  if (o.mode === 'colours' && o.dropBackground) {
    const ground = borderLabel(labels, width, height)
    wanted = wanted.filter((l) => l !== ground)
  }

  // for each pixel, the colour most often next to it that is not its own (-1 inside an area of one colour)
  const neighbour = new Int16Array(labels.length).fill(-1)
  const around = (i: number, visit: (j: number) => void): void => {
    const x = i % width
    const y = (i - x) / width
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) visit(i + dy * width + dx)
      }
    }
  }
  if (o.mode === 'colours') {
    const tally = new Int32Array(palette.length)
    for (let i = 0; i < labels.length; i++) {
      tally.fill(0)
      around(i, (j) => {
        if (labels[j] !== labels[i]) tally[labels[j]]++
      })
      let most = 0
      for (let c = 0; c < tally.length; c++) {
        if (tally[c] > most) {
          most = tally[c]
          neighbour[i] = c
        }
      }
    }
  }
  const touches = (i: number, label: number): boolean => {
    let found = false
    around(i, (j) => {
      if (labels[j] === label) found = true
    })
    return found
  }

  const layers: TraceLayer[] = []
  for (const label of wanted) {
    let values: Float32Array
    let level: number
    if (o.mode === 'bw' && threshold !== null) {
      // the greys themselves, so the edge falls between pixels where the picture puts it
      const grey = brightness(rgb)
      values = new Float32Array(grey.length)
      level = o.invert ? threshold : 1 - threshold
      for (let i = 0; i < grey.length; i++) {
        const v = o.invert ? grey[i] : 1 - grey[i]
        // where a speck was removed, the pixel is put clearly on its new side
        const inked = labels[i] === label
        values[i] = inked === v >= level ? v : inked ? level + 0.25 : level - 0.25
      }
    } else {
      // on an edge between this colour and another, how far the pixel is from the other towards
      // this one, 0..1, judged between those two colours only: a pixel half way, as on a soft edge,
      // gives 0.5, so the edge falls where the picture has it
      values = new Float32Array(labels.length)
      level = 0.5
      for (let i = 0; i < labels.length; i++) {
        const own = labels[i]
        const across = own === label ? neighbour[i] : touches(i, label) ? own : -1
        if (across < 0) {
          values[i] = own === label ? 1 : 0
          continue
        }
        const a = palette[label]
        const b = palette[across]
        const d = (c: [number, number, number]): number => (rgb[i * 3] - c[0]) ** 2 + (rgb[i * 3 + 1] - c[1]) ** 2 + (rgb[i * 3 + 2] - c[2]) ** 2
        const gap = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
        const v = gap > 0 ? Math.min(1, Math.max(0, 0.5 + (0.5 * (d(b) - d(a))) / gap)) : own === label ? 1 : 0
        const inked = own === label
        values[i] = inked === v >= level ? v : inked ? level + 0.25 : level - 0.25
      }
    }
    if (o.smoothing > 0) values = blur(values, width, height, o.smoothing)
    const region = areaOf(values, width, height, level, mmPerPixel)
    if (region.length === 0) continue
    const area = regionArea(region)
    if (area <= 0) continue
    layers.push({ color: o.mode === 'bw' ? '#000000' : hex(palette[label]), region, subpaths: regionToCurves(region, o.tolerance), area })
  }
  layers.sort((a, b) => b.area - a.area)
  if (layers.length === 0) warnings.push(o.mode === 'bw' ? 'Nothing is dark enough to trace. Move the threshold, or swap dark and light.' : 'Only the background was found.')
  // two colours that came out almost the same are better merged by choosing fewer
  for (let i = 0; i < layers.length; i++) {
    for (let j = i + 1; j < layers.length; j++) {
      if (colourDistance(layers[i].color, layers[j].color) < 40) {
        warnings.push(`Two of the colours are nearly the same (${layers[i].color} and ${layers[j].color}). Fewer colours may trace more cleanly.`)
        i = layers.length
        break
      }
    }
  }
  return { width: o.width, height: heightMm, layers, threshold, removed, warnings }
}

function colourDistance(a: string, b: string): number {
  const p = (s: string, i: number): number => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16)
  return Math.hypot(p(a, 0) - p(b, 0), p(a, 1) - p(b, 1), p(a, 2) - p(b, 2))
}

/** The pixel size to trace a picture at, for a chosen detail (longest side in pixels). */
export function traceSize(width: number, height: number, longest: number): { width: number; height: number } {
  const k = Math.min(1, longest / Math.max(width, height))
  return { width: Math.max(2, Math.round(width * k)), height: Math.max(2, Math.round(height * k)) }
}
