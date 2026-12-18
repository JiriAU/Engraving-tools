/**
 * Smooth random hills in three dimensions (Perlin's gradient noise), built on
 * the app's repeatable random numbers. Contour lines read it on the surface of
 * the tumbler itself, a ring at every height, which is what makes them join up
 * at the seam and stay the same size all the way down.
 */

import { hash01 } from '../random'

const GRADIENTS: [number, number, number][] = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1]
]

function corner(seed: number, ix: number, iy: number, iz: number, dx: number, dy: number, dz: number): number {
  const index = Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)
  const g = GRADIENTS[Math.floor(hash01(seed, index, 7) * 12)]
  return g[0] * dx + g[1] * dy + g[2] * dz
}

const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)
const mix = (a: number, b: number, t: number): number => a + (b - a) * t

/** A smooth value between about -1 and 1 that is 0 at every whole-number point. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = x - ix
  const fy = y - iy
  const fz = z - iz
  const u = ease(fx)
  const v = ease(fy)
  const w = ease(fz)
  const at = (ox: number, oy: number, oz: number): number => corner(seed, ix + ox, iy + oy, iz + oz, fx - ox, fy - oy, fz - oz)
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v),
    w
  )
}
