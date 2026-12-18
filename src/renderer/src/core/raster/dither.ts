/**
 * Turns greys into dots. A coating is either burned away or left, with
 * nothing in between, so a photo is engraved as dots: many where it is dark,
 * few where it is light.
 *
 * This has to be the last thing done to a picture, at the size it is engraved
 * at. Dots that are scaled, turned or warped afterwards smear into greys again.
 */

export type DitherKind = 'floyd' | 'jarvis' | 'stucki' | 'atkinson' | 'ordered' | 'halftone'

export interface Dots {
  kind: DitherKind
  /** halftone: from the middle of one dot to the next, in pixels */
  cell: number
  /** halftone: how far the rows of dots are turned, in degrees */
  angle: number
}

/** The ways of making dots, with names for a list to choose from. */
export const DITHERS: { value: DitherKind; label: string; title: string }[] = [
  { value: 'floyd', label: 'Floyd–Steinberg', title: 'Fine, even grain. Keeps the most detail.' },
  { value: 'jarvis', label: 'Jarvis', title: 'Smoother than Floyd–Steinberg, a little softer.' },
  { value: 'stucki', label: 'Stucki', title: 'Like Jarvis, a little cleaner and sharper.' },
  { value: 'atkinson', label: 'Atkinson', title: 'More contrast: very light and very dark areas lose their dots.' },
  { value: 'ordered', label: 'Ordered', title: 'A regular woven pattern.' },
  { value: 'halftone', label: 'Halftone', title: 'Round dots in rows that grow with the darkness, as in a newspaper.' }
]

export function isDither(v: unknown): v is DitherKind {
  return DITHERS.some((d) => d.value === v)
}

/** Where the part of a pixel's grey that a dot could not show goes: [right, down, share]. */
type Spread = { parts: number; to: [number, number, number][] }

const SPREADS: Record<'floyd' | 'jarvis' | 'stucki' | 'atkinson', Spread> = {
  floyd: {
    parts: 16,
    to: [
      [1, 0, 7],
      [-1, 1, 3],
      [0, 1, 5],
      [1, 1, 1]
    ]
  },
  jarvis: {
    parts: 48,
    to: [
      [1, 0, 7],
      [2, 0, 5],
      [-2, 1, 3],
      [-1, 1, 5],
      [0, 1, 7],
      [1, 1, 5],
      [2, 1, 3],
      [-2, 2, 1],
      [-1, 2, 3],
      [0, 2, 5],
      [1, 2, 3],
      [2, 2, 1]
    ]
  },
  stucki: {
    parts: 42,
    to: [
      [1, 0, 8],
      [2, 0, 4],
      [-2, 1, 2],
      [-1, 1, 4],
      [0, 1, 8],
      [1, 1, 4],
      [2, 1, 2],
      [-2, 2, 1],
      [-1, 2, 2],
      [0, 2, 4],
      [1, 2, 2],
      [2, 2, 1]
    ]
  },
  // passes on only six of its eight parts, which is what gives it its contrast
  atkinson: {
    parts: 8,
    to: [
      [1, 0, 1],
      [2, 0, 1],
      [-1, 1, 1],
      [0, 1, 1],
      [1, 1, 1],
      [0, 2, 1]
    ]
  }
}

/**
 * Each pixel becomes a dot or none, whichever is nearer, and what that leaves
 * out is handed to the pixels that come next. Rows are worked through to and
 * fro, which keeps the dots from lining up in one direction.
 */
function diffuse(ink: Float32Array, width: number, height: number, spread: Spread): Uint8Array {
  const out = new Uint8Array(ink.length)
  const work = ink.slice()
  for (let y = 0; y < height; y++) {
    const dir = y & 1 ? -1 : 1
    for (let x = dir === 1 ? 0 : width - 1; x >= 0 && x < width; x += dir) {
      const i = y * width + x
      const v = work[i]
      const dot = v >= 0.5 ? 1 : 0
      out[i] = dot
      const rest = (v - dot) / spread.parts
      if (rest === 0) continue
      for (const [dx, dy, share] of spread.to) {
        const nx = x + dx * dir
        const ny = y + dy
        if (nx < 0 || nx >= width || ny >= height) continue
        work[ny * width + nx] += rest * share
      }
    }
  }
  return out
}

/** The order in which the 64 places of an 8 by 8 square are filled as a grey gets darker. */
function bayer(): Uint8Array {
  const order = new Uint8Array(64)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let v = 0
      for (let bit = 0; bit < 3; bit++) {
        const xb = (x >> bit) & 1
        const yb = (y >> bit) & 1
        v |= ((xb ^ yb) << (2 * (2 - bit) + 1)) | (yb << (2 * (2 - bit)))
      }
      order[y * 8 + x] = v
    }
  }
  return order
}

function ordered(ink: Float32Array, width: number, height: number): Uint8Array {
  const order = bayer()
  const out = new Uint8Array(ink.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      out[i] = ink[i] > (order[(y & 7) * 8 + (x & 7)] + 0.5) / 64 ? 1 : 0
    }
  }
  return out
}

/** Steps in the table that says how much of a halftone square is nearer a dot's middle than a given place. */
const SCREEN_STEPS = 2048
let screen: Float32Array | null = null

/** How far a place is from the nearest dot's middle, 0 at the middle to 1 midway between four dots. */
function spot(u: number, v: number): number {
  return 0.5 - 0.25 * (Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v))
}

/**
 * For every value of `spot`, the share of a square with a smaller value. A dot
 * drawn where this is below the grey covers exactly that grey's share of the
 * square, so the tones come out as they went in.
 */
function screenTable(): Float32Array {
  if (screen) return screen
  const n = 256
  const counts = new Float64Array(SCREEN_STEPS + 1)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) counts[Math.min(SCREEN_STEPS, Math.floor(spot((i + 0.5) / n, (j + 0.5) / n) * SCREEN_STEPS))]++
  }
  screen = new Float32Array(SCREEN_STEPS + 1)
  let below = 0
  for (let s = 0; s <= SCREEN_STEPS; s++) {
    // the middle of the step: half of its own count is below it
    screen[s] = (below + counts[s] / 2) / (n * n)
    below += counts[s]
  }
  return screen
}

/** The smallest halftone square that still shows a few different greys, in pixels. */
export const LEAST_CELL = 2

/** Halftone squares smaller than this, in pixels, are laid on the pixels exactly. */
const EXACT_BELOW = 16

/**
 * The step from one dot of a fine halftone to the next, in whole pixels. A
 * step of whole pixels makes every dot of a grey the same; any other step lets
 * small dots drift over the pixels, which shows as bands and tiles. So the
 * spacing and the angle asked for are met as nearly as whole pixels allow.
 */
export function halftoneStep(cell: number, angle: number): { x: number; y: number } {
  const size = Math.max(LEAST_CELL, cell)
  const x = Math.round(size * Math.cos((angle * Math.PI) / 180))
  const y = Math.round(size * Math.sin((angle * Math.PI) / 180))
  if (x * x + y * y >= LEAST_CELL * LEAST_CELL) return { x, y }
  return { x: LEAST_CELL, y: 0 }
}

function gcd(a: number, b: number): number {
  a = Math.abs(a)
  b = Math.abs(b)
  while (b) [a, b] = [b, a % b]
  return a
}

interface Tile {
  /** the pattern repeats after this many pixels, across and down */
  size: number
  /** for every pixel of the tile, the grey from which it is part of a dot */
  from: Float32Array
}

const tiles = new Map<string, Tile>()

/**
 * A fine halftone as a tile that repeats. A square of the halftone holds a
 * fixed number of pixels; they join the dot one at a time as the grey gets
 * darker, nearest the middle first, so a grey covers its exact share.
 */
function tileFor(step: { x: number; y: number }): Tile {
  const name = `${step.x},${step.y}`
  const made = tiles.get(name)
  if (made) return made
  const { x: a, y: b } = step
  const area = a * a + b * b
  const size = area / gcd(a, b)
  const mod = (v: number): number => ((v % area) + area) % area
  // which of the square's pixels each pixel of the tile is
  const which = new Int32Array(size * size)
  const places = new Map<number, { s: number; turn: number }>()
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ku = mod(a * x + b * y)
      const kv = mod(a * y - b * x)
      const key = ku * area + kv
      which[y * size + x] = key
      if (!places.has(key)) {
        const u = ku / area
        const v = kv / area
        // pixels equally far from the middle join in turn around it, so all dots grow the same way
        places.set(key, { s: Math.round(spot(u, v) * 1e9), turn: Math.atan2(v - Math.round(v), u - Math.round(u)) })
      }
    }
  }
  const order = [...places.entries()].sort((p, q) => p[1].s - q[1].s || p[1].turn - q[1].turn)
  const level = new Map<number, number>()
  order.forEach(([key], rank) => level.set(key, (rank + 0.5) / order.length))
  const from = new Float32Array(size * size)
  for (let i = 0; i < from.length; i++) from[i] = level.get(which[i]) ?? 1
  const tile = { size, from }
  tiles.set(name, tile)
  return tile
}

function halftone(ink: Float32Array, width: number, height: number, cell: number, angle: number): Uint8Array {
  const out = new Uint8Array(ink.length)
  const size = Math.max(LEAST_CELL, cell)
  if (size < EXACT_BELOW) {
    const tile = tileFor(halftoneStep(size, angle))
    for (let y = 0; y < height; y++) {
      const row = (y % tile.size) * tile.size
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        out[i] = tile.from[row + (x % tile.size)] < ink[i] ? 1 : 0
      }
    }
    return out
  }
  // large dots are many pixels across, and are drawn where they fall
  const table = screenTable()
  const cos = Math.cos((angle * Math.PI) / 180) / size
  const sin = Math.sin((angle * Math.PI) / 180) / size
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const v = ink[i]
      if (v <= 0) continue
      const s = spot((x + 0.5) * cos + (y + 0.5) * sin, (y + 0.5) * cos - (x + 0.5) * sin)
      out[i] = v >= 1 || table[Math.min(SCREEN_STEPS, Math.floor(s * SCREEN_STEPS))] < v ? 1 : 0
    }
  }
  return out
}

/**
 * `ink` says how dark each pixel is to be, 0 not at all to 1 fully. The answer
 * has a 1 for every pixel that gets a dot.
 */
export function dither(ink: Float32Array, width: number, height: number, dots: Dots): Uint8Array {
  if (ink.length !== width * height) throw new Error('The picture and its size do not match.')
  if (dots.kind === 'ordered') return ordered(ink, width, height)
  if (dots.kind === 'halftone') return halftone(ink, width, height, dots.cell, dots.angle)
  return diffuse(ink, width, height, SPREADS[dots.kind])
}

/**
 * A warped image turned into dots: every pixel becomes black or white. Pixels
 * the image does not cover stay clear, so what lies under it still shows.
 * `data` is RGBA with straight alpha.
 */
export function ditherRgba(data: Uint8ClampedArray, width: number, height: number, dots: Dots): Uint8ClampedArray {
  const n = width * height
  const ink = new Float32Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    ink[i] = (1 - (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255) * (data[p + 3] / 255)
  }
  const made = dither(ink, width, height, dots)
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (made[i]) {
      out[p + 3] = 255
    } else if (data[p + 3] >= 128) {
      out[p] = 255
      out[p + 1] = 255
      out[p + 2] = 255
      out[p + 3] = 255
    }
  }
  return out
}

/**
 * The picture as it is written to a file, one byte a pixel: 0 where the laser
 * burns and 255 where it does not. With no dots asked for the greys are kept.
 */
export function filePixels(ink: Float32Array, width: number, height: number, dots: Dots | null): Uint8Array {
  const out = new Uint8Array(ink.length)
  if (!dots) {
    for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * (1 - Math.min(1, Math.max(0, ink[i]))))
    return out
  }
  const made = dither(ink, width, height, dots)
  for (let i = 0; i < out.length; i++) out[i] = made[i] ? 0 : 255
  return out
}

/** The share of a picture that is engraved, 0 to 1. */
export function inked(pixels: Uint8Array): number {
  if (pixels.length === 0) return 0
  let sum = 0
  for (let i = 0; i < pixels.length; i++) sum += 255 - pixels[i]
  return sum / (255 * pixels.length)
}
