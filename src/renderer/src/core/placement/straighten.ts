/**
 * A photo drawn again as it would look from straight above and from far away:
 * every millimetre of the surface the same number of pixels.
 */

import type { Pt } from '../bezier/cubic'
import type { Rect } from '../svg/types'
import { type Homography, applyH, depthH, invertH, scaleAt } from './homography'

/** Pixels as red, green, blue and opacity, row by row from the top. */
export interface Picture {
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

/**
 * The part `area` of the surface (in its millimetres) as a picture with
 * `perMm` pixels to the millimetre. `toPhoto` takes the surface's millimetres
 * to the photo's pixels. What the photo does not show is left clear.
 */
export function straighten(photo: Picture, toPhoto: Homography, area: Rect, perMm: number): Picture {
  const width = Math.max(1, Math.round(area.width * perMm))
  const height = Math.max(1, Math.round(area.height * perMm))
  if (width * height > 64_000_000) throw new Error('That picture would be too large.')
  const out = new Uint8ClampedArray(width * height * 4)
  const src = photo.data
  const sw = photo.width
  const sh = photo.height
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = toPhoto
  // the sign that "in front of the camera" has, taken from the middle of the area
  const front = Math.sign(depthH(toPhoto, { x: area.x + area.width / 2, y: area.y + area.height / 2 })) || 1
  const step = 1 / perMm
  for (let j = 0; j < height; j++) {
    const y = area.y + (j + 0.5) * step
    // along a row each of the three sums changes by the same amount from pixel to pixel
    let X = h0 * (area.x + 0.5 * step) + h1 * y + h2
    let Y = h3 * (area.x + 0.5 * step) + h4 * y + h5
    let W = h6 * (area.x + 0.5 * step) + h7 * y + h8
    const dX = h0 * step
    const dY = h3 * step
    const dW = h6 * step
    let o = j * width * 4
    for (let i = 0; i < width; i++, o += 4, X += dX, Y += dY, W += dW) {
      if (W * front <= 0) continue
      // pixel centres sit at half numbers
      const u = X / W - 0.5
      const v = Y / W - 0.5
      if (u < -0.5 || v < -0.5 || u > sw - 0.5 || v > sh - 0.5) continue
      const u0 = Math.max(0, Math.min(sw - 1, Math.floor(u)))
      const v0 = Math.max(0, Math.min(sh - 1, Math.floor(v)))
      const u1 = Math.min(sw - 1, u0 + 1)
      const v1 = Math.min(sh - 1, v0 + 1)
      const fu = Math.max(0, Math.min(1, u - u0))
      const fv = Math.max(0, Math.min(1, v - v0))
      const a = (v0 * sw + u0) * 4
      const b = (v0 * sw + u1) * 4
      const c = (v1 * sw + u0) * 4
      const d = (v1 * sw + u1) * 4
      const wa = (1 - fu) * (1 - fv)
      const wb = fu * (1 - fv)
      const wc = (1 - fu) * fv
      const wd = fu * fv
      out[o] = src[a] * wa + src[b] * wb + src[c] * wc + src[d] * wd
      out[o + 1] = src[a + 1] * wa + src[b + 1] * wb + src[c + 1] * wc + src[d + 1] * wd
      out[o + 2] = src[a + 2] * wa + src[b + 2] * wb + src[c + 2] * wc + src[d + 2] * wd
      out[o + 3] = src[a + 3] * wa + src[b + 3] * wb + src[c + 3] * wc + src[d + 3] * wd
    }
  }
  return { data: out, width, height }
}

/** The photo's pixels to one millimetre of the surface, at a place on it. */
export function photoPixelsPerMm(toPhoto: Homography, at: Pt): number {
  return scaleAt(toPhoto, at)
}

/**
 * The part of the surface a photo shows, as a rectangle around it in the
 * surface's millimetres, and never further than `reach` from the rectangle
 * `around`: a photo taken at a slant shows the surface out to the horizon.
 */
export function shownArea(toPhoto: Homography, photoWidth: number, photoHeight: number, around: Rect, reach: number): Rect {
  const limit = { minX: around.x - reach, minY: around.y - reach, maxX: around.x + around.width + reach, maxY: around.y + around.height + reach }
  let toSurface: Homography
  try {
    toSurface = invertH(toPhoto)
  } catch {
    return { x: limit.minX, y: limit.minY, width: limit.maxX - limit.minX, height: limit.maxY - limit.minY }
  }
  const front = Math.sign(depthH(toSurface, applyH(toPhoto, { x: around.x + around.width / 2, y: around.y + around.height / 2 }))) || 1
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let whole = true
  // the photo's edge, walked in steps: under a slant its corners alone do not bound what it shows
  const steps = 16
  for (let i = 0; i < steps * 4; i++) {
    const side = Math.floor(i / steps)
    const f = (i % steps) / steps
    const p = side === 0 ? { x: f * photoWidth, y: 0 } : side === 1 ? { x: photoWidth, y: f * photoHeight } : side === 2 ? { x: (1 - f) * photoWidth, y: photoHeight } : { x: 0, y: (1 - f) * photoHeight }
    if (depthH(toSurface, p) * front <= 0) {
      whole = false
      continue
    }
    const q = applyH(toSurface, p)
    minX = Math.min(minX, q.x)
    minY = Math.min(minY, q.y)
    maxX = Math.max(maxX, q.x)
    maxY = Math.max(maxY, q.y)
  }
  if (!whole || !(maxX > minX) || !(maxY > minY)) {
    minX = limit.minX
    minY = limit.minY
    maxX = limit.maxX
    maxY = limit.maxY
  }
  minX = Math.max(minX, limit.minX)
  minY = Math.max(minY, limit.minY)
  maxX = Math.min(maxX, limit.maxX)
  maxY = Math.min(maxY, limit.maxY)
  // the marker itself is always part of the picture
  minX = Math.min(minX, around.x)
  minY = Math.min(minY, around.y)
  maxX = Math.max(maxX, around.x + around.width)
  maxY = Math.max(maxY, around.y + around.height)
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}
