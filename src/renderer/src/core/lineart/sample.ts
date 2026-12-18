/**
 * Reading how much is to be engraved at a place in the picture. A mark stands
 * for the photo around it, so the photo is first made as coarse as the marks
 * are: finer detail than a mark can show would only make them jitter.
 */

import { blur } from '../raster/grey'
import type { InkImage } from './types'

/** The picture with every pixel the mean of a square of `factor` by `factor` pixels. */
export function coarser(ink: InkImage, factor: number): InkImage {
  const f = Math.max(1, Math.floor(factor))
  if (f === 1) return ink
  const width = Math.max(1, Math.ceil(ink.width / f))
  const height = Math.max(1, Math.ceil(ink.height / f))
  const data = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const y0 = y * f
    const y1 = Math.min(ink.height, y0 + f)
    for (let x = 0; x < width; x++) {
      const x0 = x * f
      const x1 = Math.min(ink.width, x0 + f)
      let sum = 0
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * ink.width
        for (let xx = x0; xx < x1; xx++) sum += ink.data[row + xx]
      }
      data[y * width + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  return { data, width, height }
}

export interface InkSampler {
  /** how much is engraved at a place given in millimetres from the top left corner; past an edge, what is at the edge */
  at(x: number, y: number): number
  /** the picture the answers are read from */
  image: InkImage
  /** the size of one of its pixels in millimetres, across and down */
  pixelW: number
  pixelH: number
}

/**
 * The photo, smoothed so that nothing finer than `detail` millimetres is left
 * in it, to be read at any place.
 */
export function inkSampler(ink: InkImage, widthMm: number, heightMm: number, detail: number): InkSampler {
  if (!(ink.width > 0) || !(ink.height > 0) || ink.data.length < ink.width * ink.height) throw new Error('There is no photo to draw from.')
  const pixel = widthMm / ink.width
  // a pixel a quarter of the detail wide is fine enough to read between
  const image = coarser(ink, Math.floor(detail / 4 / pixel))
  const pixelW = widthMm / image.width
  const pixelH = heightMm / image.height
  const data = blur(image.data, image.width, image.height, detail / 2.5 / Math.max(pixelW, pixelH))
  const { width, height } = image
  const at = (x: number, y: number): number => {
    // pixel middles are the places the values belong to
    const fx = Math.min(width - 1, Math.max(0, x / pixelW - 0.5))
    const fy = Math.min(height - 1, Math.max(0, y / pixelH - 0.5))
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const x1 = Math.min(width - 1, x0 + 1)
    const y1 = Math.min(height - 1, y0 + 1)
    const tx = fx - x0
    const ty = fy - y0
    const top = data[y0 * width + x0] * (1 - tx) + data[y0 * width + x1] * tx
    const bottom = data[y1 * width + x0] * (1 - tx) + data[y1 * width + x1] * tx
    const v = top * (1 - ty) + bottom * ty
    return v < 0 ? 0 : v > 1 ? 1 : v
  }
  return { at, image: { data, width, height }, pixelW, pixelH }
}
