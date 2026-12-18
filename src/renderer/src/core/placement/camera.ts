/**
 * Where the camera was when a photo of a flat surface was taken, worked out
 * from the photo itself and the camera's height. It is needed for one thing:
 * the top of a thick item is nearer the camera than the surface it lies on,
 * so it looks larger and pushed outward from the point under the camera.
 */

import type { Pt } from '../bezier/cubic'
import { type Homography, multiplyH, scaleAboutH } from './homography'

export interface Camera {
  /** the point of the surface straight under the lens, in the surface's millimetres */
  foot: Pt
  /** the lens above the surface, in millimetres */
  height: number
  /** how far the camera looked away from straight down, in degrees */
  tilt: number
  /** the lens's focal length in the photo's pixels */
  focal: number
}

type V3 = [number, number, number]

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function length(a: V3): number {
  return Math.hypot(a[0], a[1], a[2])
}

/**
 * The camera for one focal length. `h` takes the surface's millimetres to the
 * photo's pixels, counted from the middle of the photo.
 */
function cameraWith(h: Homography, focal: number): Camera | null {
  // the columns of the mapping, as the camera sees them: the surface's two axes and its origin
  const a1: V3 = [h[0] / focal, h[3] / focal, h[6]]
  const a2: V3 = [h[1] / focal, h[4] / focal, h[7]]
  const a3: V3 = [h[2] / focal, h[5] / focal, h[8]]
  const size = Math.sqrt(length(a1) * length(a2))
  if (!(size > 0)) return null
  // the surface lies in front of the camera
  const k = (a3[2] < 0 ? -1 : 1) / size
  const r1: V3 = [a1[0] * k, a1[1] * k, a1[2] * k]
  const r2: V3 = [a2[0] * k, a2[1] * k, a2[2] * k]
  const t: V3 = [a3[0] * k, a3[1] * k, a3[2] * k]
  const n = cross(r1, r2)
  const nl = length(n)
  if (!(nl > 0)) return null
  // the surface's third axis, away from the camera, one millimetre long
  const r3: V3 = [n[0] / nl, n[1] / nl, n[2] / nl]
  // the camera is where r1 x + r2 y + r3 z + t = 0
  const det = r1[0] * (r2[1] * r3[2] - r2[2] * r3[1]) - r2[0] * (r1[1] * r3[2] - r1[2] * r3[1]) + r3[0] * (r1[1] * r2[2] - r1[2] * r2[1])
  if (!(Math.abs(det) > 1e-12)) return null
  const b: V3 = [-t[0], -t[1], -t[2]]
  const x = (b[0] * (r2[1] * r3[2] - r2[2] * r3[1]) - r2[0] * (b[1] * r3[2] - b[2] * r3[1]) + r3[0] * (b[1] * r2[2] - b[2] * r2[1])) / det
  const y = (r1[0] * (b[1] * r3[2] - b[2] * r3[1]) - b[0] * (r1[1] * r3[2] - r1[2] * r3[1]) + r3[0] * (r1[1] * b[2] - r1[2] * b[1])) / det
  const z = (r1[0] * (r2[1] * b[2] - r2[2] * b[1]) - r2[0] * (r1[1] * b[2] - r1[2] * b[1]) + b[0] * (r1[1] * r2[2] - r1[2] * r2[1])) / det
  return { foot: { x, y }, height: -z, tilt: (Math.acos(Math.min(1, Math.abs(r3[2]))) * 180) / Math.PI, focal }
}

/** How far a focal length is from making the surface's two axes as long as each other and square to each other: 0 when it fits the photo. */
function misfit(h: Homography, focal: number): number {
  const a1: V3 = [h[0] / focal, h[3] / focal, h[6]]
  const a2: V3 = [h[1] / focal, h[4] / focal, h[7]]
  const l1 = length(a1)
  const l2 = length(a2)
  if (!(l1 > 0) || !(l2 > 0)) return 1
  const skew = (a1[0] * a2[0] + a1[1] * a2[1] + a1[2] * a2[2]) / (l1 * l2)
  const uneven = (l1 - l2) / (l1 + l2)
  return Math.sqrt(skew * skew + uneven * uneven)
}

/** How well a height measured by hand with a tape is known, as a share of it. */
const HEIGHT_SURE = 0.05

/**
 * The camera that took a photo, from the mapping of the surface's millimetres
 * to the photo's pixels, the photo's size and the height of the lens above
 * the surface as it was measured.
 *
 * Two things say how long the lens is, and with it where the camera was. A
 * photo taken at a slant says it itself: only one lens makes the marker's
 * sides square to each other. A photo taken from straight above says nothing,
 * and there the measured height decides. The answer is the lens that fits
 * both best, each weighed by how well it is known: the height to a twentieth,
 * the marks in the photo to about `markError` pixels of the `markerPixels` the
 * marker is wide there. So the height that comes back can differ from the one
 * that was measured.
 *
 * The lens is taken to look through the middle of the photo, which holds for a
 * photo that was not cropped. Null when the photo fits no camera at all.
 */
export function cameraFrom(toPhoto: Homography, photoWidth: number, photoHeight: number, height: number, markerPixels = Math.hypot(photoWidth, photoHeight) / 3, markError = 1): Camera | null {
  if (!(height > 0) || !(photoWidth > 0) || !(photoHeight > 0) || !(markerPixels > 0)) return null
  const centred = multiplyH([1, 0, -photoWidth / 2, 0, 1, -photoHeight / 2, 0, 0, 1], toPhoto)
  // a mark that is out by a pixel bends the marker by about twice that share of its size
  const bend = (2 * markError) / markerPixels
  const cost = (focal: number): number => {
    const c = cameraWith(centred, focal)
    if (!c || !(c.height > 0)) return Infinity
    const byPhoto = misfit(centred, focal) / bend
    const byTape = Math.log(c.height / height) / HEIGHT_SURE
    return byPhoto * byPhoto + byTape * byTape
  }
  // every lens a phone could have, and well beyond: from a tenth to twenty times the photo's diagonal
  const across = Math.hypot(photoWidth, photoHeight)
  const steps = 400
  const ratio = Math.pow(200, 1 / steps)
  let best = -1
  let least = Infinity
  for (let i = 0; i <= steps; i++) {
    const c = cost((across / 10) * Math.pow(ratio, i))
    if (c < least) {
      least = c
      best = i
    }
  }
  if (best < 0) return null
  // closed in on between the neighbours of the best step
  let low = Math.log((across / 10) * Math.pow(ratio, best - 1))
  let high = Math.log((across / 10) * Math.pow(ratio, best + 1))
  const golden = (Math.sqrt(5) - 1) / 2
  let a = high - golden * (high - low)
  let b = low + golden * (high - low)
  let costA = cost(Math.exp(a))
  let costB = cost(Math.exp(b))
  for (let i = 0; i < 70; i++) {
    if (costA < costB) {
      high = b
      b = a
      costB = costA
      a = high - golden * (high - low)
      costA = cost(Math.exp(a))
    } else {
      low = a
      a = b
      costA = costB
      b = low + golden * (high - low)
      costB = cost(Math.exp(b))
    }
  }
  return cameraWith(centred, Math.exp((low + high) / 2))
}

/**
 * The mapping for a level that lies `lift` millimetres above the surface the
 * marks are on, such as the top of a thick item: from true millimetres on that
 * level to the photo's pixels. A point up there is seen where its line of
 * sight meets the surface, further out from the point under the camera.
 */
export function liftedView(toPhoto: Homography, camera: Camera, lift: number): Homography {
  if (!(lift > 0)) return toPhoto
  if (!(lift < camera.height)) throw new Error('The item cannot be as tall as the camera is high.')
  return multiplyH(toPhoto, scaleAboutH(camera.foot, camera.height / (camera.height - lift)))
}

/** Where something on the marks' surface shows on the lifted level's picture: nearer the point under the camera. */
export function seenOnLift(p: Pt, camera: Camera, lift: number): Pt {
  const k = (camera.height - lift) / camera.height
  return { x: camera.foot.x + (p.x - camera.foot.x) * k, y: camera.foot.y + (p.y - camera.foot.y) * k }
}
