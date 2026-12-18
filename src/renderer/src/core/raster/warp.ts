/**
 * Warps a bitmap. For every output pixel the warp map is run backwards to
 * find which part of the source image belongs there.
 *
 * Everything here is plain data and pure functions, so the job can be posted
 * to a worker.
 */

import { type LayoutInput, computeLayout } from '../geometry/layout'
import { type MapSpec, buildMap } from '../geometry/mappings/offset'
import type { Bounds, WarpMap } from '../geometry/mappings/types'
import type { Matrix } from '../svg/transform'
import { type Dots, ditherRgba } from './dither'

export interface RasterJob {
  /** the job's layout; its map and seam limits are used unless `target` is given */
  layout?: LayoutInput
  /** one copy of a pattern: its own map, and the limits to cut it to */
  target?: { map: MapSpec; clip: Bounds | null }
  /** source pixels, RGBA, straight alpha */
  src: Uint8ClampedArray
  srcWidth: number
  srcHeight: number
  /** from design millimetres to source pixel coordinates */
  designToSrc: Matrix
  outWidth: number
  outHeight: number
  /** from output pixel coordinates to output space (u, v) in millimetres */
  pixelToOut: Matrix
  /** samples per pixel along each axis */
  supersample: number
  /**
   * Turn the warped image into dots, for a coating that is either burned away or left.
   * This is done last, on the pixels of the output, so nothing smears the dots afterwards.
   */
  dots?: Dots | null
}

export interface RasterResult {
  data: Uint8ClampedArray
  width: number
  height: number
}

export function warpRaster(job: RasterJob, onProgress?: (fraction: number) => void): RasterResult {
  let map: WarpMap
  let clip: Bounds | null
  if (job.target) {
    map = buildMap(job.target.map)
    clip = job.target.clip
  } else if (job.layout) {
    const layout = computeLayout(job.layout)
    map = layout.map
    clip = layout.clip
  } else {
    throw new Error('The image job has no map.')
  }
  const { src, srcWidth: sw, srcHeight: sh, outWidth: ow, outHeight: oh } = job
  const [pa, pb, pc, pd, pe, pf] = job.pixelToOut
  const [sa, sb, sc, sd, se, sf] = job.designToSrc
  const n = Math.max(1, Math.round(job.supersample))
  const out = new Uint8ClampedArray(ow * oh * 4)
  const W = map.width
  const H = map.height
  const inv = 1 / (n * n)

  for (let py = 0; py < oh; py++) {
    for (let px = 0; px < ow; px++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let j = 0; j < n; j++) {
        const oy = py + (j + 0.5) / n
        for (let i = 0; i < n; i++) {
          const ox = px + (i + 0.5) / n
          const u = pa * ox + pc * oy + pe
          const v = pb * ox + pd * oy + pf
          if (clip && (u < clip.uMin || u > clip.uMax || v < clip.vMin || v > clip.vMax)) continue
          const d = map.inverse(u, v)
          if (d.X < 0 || d.X > W || d.Y < 0 || d.Y > H) continue
          // source position; pixel centres sit at half-integers
          const fx = sa * d.X + sc * d.Y + se - 0.5
          const fy = sb * d.X + sd * d.Y + sf - 0.5
          if (fx < -0.5 || fy < -0.5 || fx > sw - 0.5 || fy > sh - 0.5) continue
          const x0 = Math.floor(fx)
          const y0 = Math.floor(fy)
          const tx = fx - x0
          const ty = fy - y0
          const xa = x0 < 0 ? 0 : x0
          const ya = y0 < 0 ? 0 : y0
          const xb = x0 + 1 >= sw ? sw - 1 : x0 + 1
          const yb = y0 + 1 >= sh ? sh - 1 : y0 + 1
          const i00 = (ya * sw + xa) * 4
          const i10 = (ya * sw + xb) * 4
          const i01 = (yb * sw + xa) * 4
          const i11 = (yb * sw + xb) * 4
          const w00 = (1 - tx) * (1 - ty)
          const w10 = tx * (1 - ty)
          const w01 = (1 - tx) * ty
          const w11 = tx * ty
          // blend with premultiplied alpha so transparent pixels do not bleed colour
          const a00 = src[i00 + 3] * w00
          const a10 = src[i10 + 3] * w10
          const a01 = src[i01 + 3] * w01
          const a11 = src[i11 + 3] * w11
          r += src[i00] * a00 + src[i10] * a10 + src[i01] * a01 + src[i11] * a11
          g += src[i00 + 1] * a00 + src[i10 + 1] * a10 + src[i01 + 1] * a01 + src[i11 + 1] * a11
          b += src[i00 + 2] * a00 + src[i10 + 2] * a10 + src[i01 + 2] * a01 + src[i11 + 2] * a11
          a += a00 + a10 + a01 + a11
        }
      }
      if (a > 0) {
        const o = (py * ow + px) * 4
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
        out[o + 3] = a * inv
      }
    }
    if (onProgress && (py & 31) === 0) onProgress(py / oh)
  }
  return { data: job.dots ? ditherRgba(out, ow, oh, job.dots) : out, width: ow, height: oh }
}
