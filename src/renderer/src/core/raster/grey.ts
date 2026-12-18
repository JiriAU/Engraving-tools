/**
 * A photo as greys, and what is done to it before it is engraved: levels,
 * brightness, contrast, sharpening, and turning it into a negative.
 *
 * Everything here is plain data and pure functions, so the work can be done
 * in a worker.
 */

export interface GreyImage {
  width: number
  height: number
  /** one value a pixel, 0 black to 1 white */
  data: Float32Array
  /** how solid each pixel is, 0 clear to 1 solid; null when the picture is solid throughout */
  alpha: Float32Array | null
}

/** The greys of a picture given as RGBA with straight alpha. */
export function toGrey(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GreyImage {
  const n = width * height
  const data = new Float32Array(n)
  let alpha: Float32Array | null = null
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    // the weights a television uses: green counts most, blue least
    data[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255
    const a = rgba[p + 3]
    if (a < 255) {
      if (!alpha) alpha = new Float32Array(n).fill(1)
      alpha[i] = a / 255
    }
  }
  return { width, height, data, alpha }
}

export interface Tone {
  /** the grey that becomes black, 0 to 1 */
  black: number
  /** the grey that becomes white, 0 to 1 */
  white: number
  /** -1 darker to 1 lighter: moves the greys in between and leaves black and white where they are */
  brightness: number
  /** -1 flatter to 1 harder, around the middle grey */
  contrast: number
  /** light and dark change places */
  negative: boolean
}

export const PLAIN_TONE: Tone = { black: 0, white: 1, brightness: 0, contrast: 0, negative: false }

/** The least that black and white may lie apart. */
const LEAST_RANGE = 1 / 255

/** What one grey becomes. */
export function toneOf(v: number, tone: Tone): number {
  const black = Math.min(Math.max(tone.black, 0), 1 - LEAST_RANGE)
  const white = Math.max(Math.min(tone.white, 1), black + LEAST_RANGE)
  let t = Math.min(1, Math.max(0, (v - black) / (white - black)))
  if (tone.brightness !== 0) t = t ** (3 ** -Math.min(1, Math.max(-1, tone.brightness)))
  if (tone.contrast !== 0) {
    // an S-shaped curve through the middle grey that leaves black and white alone
    const k = 3 ** Math.min(1, Math.max(-1, tone.contrast))
    t = t < 0.5 ? 0.5 * (2 * t) ** k : 1 - 0.5 * (2 * (1 - t)) ** k
  }
  return tone.negative ? 1 - t : t
}

/** Steps in the table the tone is read from. A photo has 256 greys, so this loses nothing. */
const TABLE = 1024

function toneTable(tone: Tone): Float32Array {
  const table = new Float32Array(TABLE + 1)
  for (let i = 0; i <= TABLE; i++) table[i] = toneOf(i / TABLE, tone)
  return table
}

/**
 * Black and white points that use the whole range from black to white:
 * the darkest and lightest greys of the picture, leaving out the given
 * fraction of pixels at each end so that a few specks do not decide it.
 */
export function autoLevels(grey: GreyImage, leaveOut = 0.005): { black: number; white: number } {
  const counts = new Float64Array(256)
  let total = 0
  for (let i = 0; i < grey.data.length; i++) {
    const a = grey.alpha ? grey.alpha[i] : 1
    if (a <= 0) continue
    counts[Math.min(255, Math.max(0, Math.round(grey.data[i] * 255)))] += a
    total += a
  }
  if (total === 0) return { black: 0, white: 1 }
  const limit = total * leaveOut
  let lo = 0
  let sum = 0
  while (lo < 255 && sum + counts[lo] <= limit) sum += counts[lo++]
  let hi = 255
  sum = 0
  while (hi > 0 && sum + counts[hi] <= limit) sum += counts[hi--]
  // a picture of one grey has no range to stretch
  if (hi - lo < 2) return { black: 0, white: 1 }
  return { black: lo / 255, white: hi / 255 }
}

/** A blur with a bell-shaped spread, the given number of pixels wide (its standard deviation). */
export function blur(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (!(radius > 0)) return data.slice()
  const reach = Math.max(1, Math.ceil(radius * 3))
  const weights = new Float32Array(reach + 1)
  let sum = 0
  for (let i = 0; i <= reach; i++) {
    weights[i] = Math.exp(-(i * i) / (2 * radius * radius))
    sum += i === 0 ? weights[i] : 2 * weights[i]
  }
  for (let i = 0; i <= reach; i++) weights[i] /= sum

  // along the rows, then along the columns; past an edge the edge pixel is repeated
  const rows = new Float32Array(data.length)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let v = data[row + x] * weights[0]
      for (let k = 1; k <= reach; k++) {
        const left = x - k < 0 ? 0 : x - k
        const right = x + k >= width ? width - 1 : x + k
        v += (data[row + left] + data[row + right]) * weights[k]
      }
      rows[row + x] = v
    }
  }
  const out = new Float32Array(data.length)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let k = 0; k <= reach; k++) {
      const up = (y - k < 0 ? 0 : y - k) * width
      const down = (y + k >= height ? height - 1 : y + k) * width
      const w = weights[k]
      if (k === 0) for (let x = 0; x < width; x++) out[row + x] = rows[row + x] * w
      else for (let x = 0; x < width; x++) out[row + x] += (rows[up + x] + rows[down + x]) * w
    }
  }
  return out
}

export interface Sharpen {
  /** how much of the difference from the blurred picture is added back: 0 none, 1 a clear sharpening */
  amount: number
  /** how wide an edge is taken to be, in pixels */
  radius: number
}

/**
 * The picture with its tone changed and then sharpened. Sharpening comes last
 * and is done at the size the picture is engraved at, so the edges it draws
 * are as wide in engraved lines as asked for.
 */
export function adjust(grey: GreyImage, tone: Tone, sharpen: Sharpen): GreyImage {
  const { width, height, alpha } = grey
  const table = toneTable(tone)
  const data = new Float32Array(grey.data.length)
  for (let i = 0; i < data.length; i++) {
    const v = grey.data[i]
    data[i] = table[v <= 0 ? 0 : v >= 1 ? TABLE : Math.round(v * TABLE)]
  }
  if (sharpen.amount > 0 && sharpen.radius > 0) {
    let soft: Float32Array
    if (alpha) {
      // clear pixels have no grey of their own: leave them out of the blur, so no halo grows along a cut-out's edge
      const weighted = new Float32Array(data.length)
      for (let i = 0; i < data.length; i++) weighted[i] = data[i] * alpha[i]
      soft = blur(weighted, width, height, sharpen.radius)
      const cover = blur(alpha, width, height, sharpen.radius)
      for (let i = 0; i < soft.length; i++) soft[i] = cover[i] > 1e-4 ? soft[i] / cover[i] : data[i]
    } else {
      soft = blur(data, width, height, sharpen.radius)
    }
    for (let i = 0; i < data.length; i++) {
      const v = data[i] + sharpen.amount * (data[i] - soft[i])
      data[i] = v < 0 ? 0 : v > 1 ? 1 : v
    }
  }
  return { width, height, data, alpha }
}

/** How dark each pixel is to be engraved, 0 not at all to 1 fully. Clear pixels are not engraved. */
export function inkOf(grey: GreyImage): Float32Array {
  const ink = new Float32Array(grey.data.length)
  for (let i = 0; i < ink.length; i++) ink[i] = (1 - grey.data[i]) * (grey.alpha ? grey.alpha[i] : 1)
  return ink
}

/**
 * A smaller picture for showing a large one whole: every pixel is the mean of
 * a square of `factor` by `factor` pixels. Dots shown this way keep their
 * tone, where leaving pixels out would draw patterns that are not there.
 */
export function reduce(pixels: Uint8Array, width: number, height: number, factor: number): { pixels: Uint8Array; width: number; height: number } {
  const k = Math.max(1, Math.round(factor))
  if (k === 1) return { pixels, width, height }
  const w = Math.max(1, Math.floor(width / k))
  const h = Math.max(1, Math.floor(height / k))
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      let count = 0
      const yEnd = Math.min(height, (y + 1) * k)
      const xEnd = Math.min(width, (x + 1) * k)
      for (let sy = y * k; sy < yEnd; sy++) {
        const row = sy * width
        for (let sx = x * k; sx < xEnd; sx++) {
          sum += pixels[row + sx]
          count++
        }
      }
      out[y * w + x] = Math.round(sum / count)
    }
  }
  return { pixels: out, width: w, height: h }
}
