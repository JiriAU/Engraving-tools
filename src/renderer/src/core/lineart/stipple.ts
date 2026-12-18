/**
 * Stipple: dots of one size, many where much is to be engraved and few where
 * little is. The dots are first thrown by chance, more of them where the photo
 * asks for more, and then each is moved to the middle of the patch of photo
 * that is nearer to it than to any other dot, a few times over. That spreads
 * them evenly without lining them up (Lloyd's method, as Secord used it for
 * stippling).
 */

import { hash01 } from '../random'
import type { Dot } from './marks'
import { coarser } from './sample'
import { type InkImage, MAX_MARKS } from './types'

/** How many times the dots are moved. More changes little. */
const ROUNDS = 14

export interface Stippled {
  dots: Dot[]
  /** more dots were asked for than are allowed */
  capped: boolean
}

/**
 * @param fullness the share of the area the dots cover where everything is to be engraved
 * @param dot the size of a dot across
 */
export function stipple(ink: InkImage, widthMm: number, heightMm: number, dot: number, fullness: number, seed: number): Stippled {
  // the photo is read no finer than half a dot, and with no more than some 200,000 places
  const pixel = widthMm / ink.width
  const coarse = Math.max(dot / 2, Math.sqrt((widthMm * heightMm) / 200000))
  const image = coarser(ink, Math.floor(coarse / pixel))
  const { width, height, data } = image
  const pw = widthMm / width
  const ph = heightMm / height

  // how many dots it takes to cover the asked share of what is to be engraved
  let total = 0
  for (let i = 0; i < data.length; i++) total += data[i]
  const dotArea = (Math.PI * dot * dot) / 4
  let count = Math.round((fullness * total * pw * ph) / dotArea)
  const capped = count > MAX_MARKS
  if (capped) count = MAX_MARKS
  if (count <= 0 || !(total > 0)) return { dots: [], capped: false }

  // thrown by chance, evenly through the photo's own distribution: more where it asks for more
  const sums = new Float64Array(data.length)
  let run = 0
  for (let i = 0; i < data.length; i++) {
    run += data[i]
    sums[i] = run
  }
  const xs = new Float64Array(count)
  const ys = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const target = ((i + hash01(seed, i, 0)) / count) * run
    let lo = 0
    let hi = data.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sums[mid] < target) lo = mid + 1
      else hi = mid
    }
    xs[i] = ((lo % width) + hash01(seed, i, 1)) * pw
    ys[i] = (Math.floor(lo / width) + hash01(seed, i, 2)) * ph
  }

  // A patch pulls its dot with the square of what the photo asks for there. Pulled by the plain
  // value, the dots would end up spread more evenly than the photo: dark parts too light.
  const cell = Math.max(Math.sqrt((widthMm * heightMm) / count), Math.max(pw, ph))
  const cols = Math.max(1, Math.ceil(widthMm / cell))
  const rows = Math.max(1, Math.ceil(heightMm / cell))
  const head = new Int32Array(cols * rows)
  const next = new Int32Array(count)
  const sumW = new Float64Array(count)
  const sumX = new Float64Array(count)
  const sumY = new Float64Array(count)
  const fill = (): void => {
    head.fill(-1)
    for (let i = 0; i < count; i++) {
      const c = Math.min(cols - 1, Math.max(0, Math.floor(xs[i] / cell)))
      const r = Math.min(rows - 1, Math.max(0, Math.floor(ys[i] / cell)))
      next[i] = head[r * cols + c]
      head[r * cols + c] = i
    }
  }
  /** The dot nearest to a place, looked for in wider and wider squares of the grid around it. */
  const nearest = (x: number, y: number, reach: number): number => {
    const c0 = Math.min(cols - 1, Math.max(0, Math.floor(x / cell)))
    const r0 = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)))
    let best = -1
    let bestD = Infinity
    for (let ring = 0; ring <= reach; ring++) {
      // nothing in a wider square can be nearer than what has been found
      if (best >= 0 && bestD <= (ring - 1) * cell * ((ring - 1) * cell)) break
      for (let r = r0 - ring; r <= r0 + ring; r++) {
        if (r < 0 || r >= rows) continue
        const edge = r === r0 - ring || r === r0 + ring
        for (let c = c0 - ring; c <= c0 + ring; c += edge ? 1 : 2 * ring || 1) {
          if (c < 0 || c >= cols) continue
          for (let i = head[r * cols + c]; i >= 0; i = next[i]) {
            const d = (xs[i] - x) * (xs[i] - x) + (ys[i] - y) * (ys[i] - y)
            if (d < bestD) {
              bestD = d
              best = i
            }
          }
        }
      }
    }
    return best
  }
  for (let round = 0; round < ROUNDS; round++) {
    fill()
    sumW.fill(0)
    sumX.fill(0)
    sumY.fill(0)
    for (let py = 0; py < height; py++) {
      const y = (py + 0.5) * ph
      for (let px = 0; px < width; px++) {
        const v = data[py * width + px]
        if (v < 0.004) continue
        const x = (px + 0.5) * pw
        const i = nearest(x, y, 8)
        if (i < 0) continue
        const w = v * v
        sumW[i] += w
        sumX[i] += w * x
        sumY[i] += w * y
      }
    }
    for (let i = 0; i < count; i++) {
      if (sumW[i] > 0) {
        xs[i] = sumX[i] / sumW[i]
        ys[i] = sumY[i] / sumW[i]
      }
    }
  }

  // every dot wholly in the picture, and none on another
  const r = dot / 2
  for (let i = 0; i < count; i++) {
    xs[i] = Math.min(Math.max(xs[i], r), Math.max(r, widthMm - r))
    ys[i] = Math.min(Math.max(ys[i], r), Math.max(r, heightMm - r))
  }
  fill()
  const apart = dot * 1.02
  const kept = new Uint8Array(count)
  const dots: Dot[] = []
  for (let i = 0; i < count; i++) {
    const c0 = Math.min(cols - 1, Math.max(0, Math.floor(xs[i] / cell)))
    const r0 = Math.min(rows - 1, Math.max(0, Math.floor(ys[i] / cell)))
    const reach = Math.max(1, Math.ceil(apart / cell))
    let free = true
    for (let rr = Math.max(0, r0 - reach); free && rr <= Math.min(rows - 1, r0 + reach); rr++) {
      for (let cc = Math.max(0, c0 - reach); free && cc <= Math.min(cols - 1, c0 + reach); cc++) {
        for (let j = head[rr * cols + cc]; j >= 0; j = next[j]) {
          if (j !== i && kept[j] && Math.hypot(xs[j] - xs[i], ys[j] - ys[i]) < apart) {
            free = false
            break
          }
        }
      }
    }
    if (!free) continue
    kept[i] = 1
    dots.push({ x: xs[i], y: ys[i], r })
  }
  return { dots, capped }
}
