/**
 * A made-up phone photo to try photo placement with, drawn the way a camera
 * would see it: a table, a board with the laser's marks scored on it, and a
 * thick piece of slate lying between them. Because every measure of it is
 * known, it also shows whether the straightening is right.
 */

import type { Pt } from '../bezier/cubic'
import { hash01 } from '../random'
import { CHECK_ARM, MARK_ARM, MARK_RING, type Marker, checkPoints, markerCorners } from './marker'
import type { Picture } from './straighten'

export interface SampleScene {
  marker: Marker
  /** how thick the slate is: its top above the marks */
  thick: number
  /** the lens above the marks */
  cameraHeight: number
  /** the point of the board under the lens */
  foot: Pt
  /** where the camera looks, on the board */
  aim: Pt
  /** the camera turned about its own line of sight, in degrees */
  roll: number
  /** focal length for a photo 1600 pixels wide */
  focal: number
  /** the slate's outline as seen from above, clockwise */
  slate: Pt[]
  /** a round hole through the slate, to hang it by */
  hole: { at: Pt; radius: number }
  /** a chalk dot on the slate */
  dot: { at: Pt; radius: number }
}

export const SAMPLE: SampleScene = {
  marker: { kind: 'marks', width: 200, height: 140 },
  thick: 18,
  cameraHeight: 450,
  foot: { x: 118, y: 92 },
  aim: { x: 100, y: 70 },
  roll: 2.5,
  focal: 2000,
  slate: [
    { x: 38, y: 34 },
    { x: 96, y: 22 },
    { x: 158, y: 30 },
    { x: 170, y: 74 },
    { x: 150, y: 112 },
    { x: 92, y: 120 },
    { x: 44, y: 106 },
    { x: 30, y: 66 }
  ],
  hole: { at: { x: 52, y: 44 }, radius: 4 },
  dot: { at: { x: 140, y: 96 }, radius: 1.6 }
}

type V3 = [number, number, number]

interface Rig {
  eye: V3
  right: V3
  down: V3
  forward: V3
  focal: number
  cx: number
  cy: number
}

function unit(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}

function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** The camera's axes. The surface's third axis points into the table, so the lens is at minus its height. */
function rig(scene: SampleScene, width: number, height: number): Rig {
  const eye: V3 = [scene.foot.x, scene.foot.y, -scene.cameraHeight]
  const forward = unit([scene.aim.x - eye[0], scene.aim.y - eye[1], -eye[2]])
  const a = (scene.roll * Math.PI) / 180
  // the top of the photo points to the back of the table, turned by the roll
  const up: V3 = [Math.sin(a), -Math.cos(a), 0]
  const along = dot(up, forward)
  const down = unit([-(up[0] - along * forward[0]), -(up[1] - along * forward[1]), -(up[2] - along * forward[2])])
  const right: V3 = [down[1] * forward[2] - down[2] * forward[1], down[2] * forward[0] - down[0] * forward[2], down[0] * forward[1] - down[1] * forward[0]]
  return { eye, right, down, forward, focal: (scene.focal * width) / 1600, cx: width / 2, cy: height / 2 }
}

/** Where a point shows in the sample photo, in its pixels. `above` is how far it lies above the marks. */
export function sampleProject(p: Pt, above: number, width: number, height: number, scene: SampleScene = SAMPLE): Pt {
  const r = rig(scene, width, height)
  const v: V3 = [p.x - r.eye[0], p.y - r.eye[1], -above - r.eye[2]]
  const z = dot(v, r.forward)
  return { x: r.cx + (r.focal * dot(v, r.right)) / z, y: r.cy + (r.focal * dot(v, r.down)) / z }
}

/** Where the four corner marks show in the sample photo. */
export function sampleMarks(width: number, height: number, scene: SampleScene = SAMPLE): Pt[] {
  return markerCorners(scene.marker).map((c) => sampleProject(c, 0, width, height, scene))
}

function inside(poly: Pt[], x: number, y: number): boolean {
  // the outline bulges everywhere, so a point is inside when it is on the same side of every edge
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false
  }
  return true
}

function onCross(x: number, y: number, c: Pt, arm: number, half: number): boolean {
  const dx = Math.abs(x - c.x)
  const dy = Math.abs(y - c.y)
  return (dy <= half && dx <= arm) || (dx <= half && dy <= arm)
}

type Rgb = [number, number, number]

const BOARD: Rgb = [226, 214, 190]
const SCORED: Rgb = [92, 60, 40]
const SLATE_SIDE: Rgb = [36, 38, 44]
const CHALK: Rgb = [236, 236, 230]

/** The sample photo, `width` pixels wide and three quarters as high. */
export function samplePicture(width = 1600, scene: SampleScene = SAMPLE): Picture {
  const height = Math.round((width * 3) / 4)
  const r = rig(scene, width, height)
  const data = new Uint8ClampedArray(width * height * 4)
  const corners = markerCorners(scene.marker)
  const checks = checkPoints(scene.marker)
  const half = 0.3
  const edge = 22
  const { marker, slate, hole, dot: chalk, thick } = scene

  /** The colour seen along one line of sight. */
  const see = (u: number, v: number): Rgb => {
    const dx = (u - r.cx) / r.focal
    const dy = (v - r.cy) / r.focal
    const dir: V3 = [r.right[0] * dx + r.down[0] * dy + r.forward[0], r.right[1] * dx + r.down[1] * dy + r.forward[1], r.right[2] * dx + r.down[2] * dy + r.forward[2]]
    // the top of the slate first: it is nearer
    const sTop = (-thick - r.eye[2]) / dir[2]
    const tx = r.eye[0] + sTop * dir[0]
    const ty = r.eye[1] + sTop * dir[1]
    const sGround = -r.eye[2] / dir[2]
    const gx = r.eye[0] + sGround * dir[0]
    const gy = r.eye[1] + sGround * dir[1]
    const throughHoleTop = Math.hypot(tx - hole.at.x, ty - hole.at.y) < hole.radius
    if (inside(slate, tx, ty) && !throughHoleTop) {
      if (Math.hypot(tx - chalk.at.x, ty - chalk.at.y) < chalk.radius) return CHALK
      const grain = (hash01(7, Math.floor(tx * 1.5), Math.floor(ty * 1.5)) - 0.5) * 9
      return [64 + grain, 68 + grain, 76 + grain]
    }
    if (inside(slate, gx, gy) && Math.hypot(gx - hole.at.x, gy - hole.at.y) >= hole.radius) return SLATE_SIDE
    if (throughHoleTop && Math.hypot(gx - hole.at.x, gy - hole.at.y) >= hole.radius) return SLATE_SIDE
    // the board, with the marks scored into it
    if (gx >= -edge && gy >= -edge && gx <= marker.width + edge && gy <= marker.height + edge) {
      for (const c of corners) if (onCross(gx, gy, c, MARK_ARM, half)) return SCORED
      for (const c of checks) if (onCross(gx, gy, c, CHECK_ARM, half)) return SCORED
      if (Math.abs(Math.hypot(gx - corners[0].x, gy - corners[0].y) - MARK_RING) <= half) return SCORED
      const fibre = (hash01(11, Math.floor(gx * 0.8), Math.floor(gy * 3)) - 0.5) * 6
      return [BOARD[0] + fibre, BOARD[1] + fibre, BOARD[2] + fibre]
    }
    // the table: wood, in bands along its length
    const band = Math.sin(gy * 0.33 + 2.4 * Math.sin(gx * 0.021)) * 9 + Math.sin(gy * 1.7 + gx * 0.05) * 4
    return [158 + band, 120 + band * 0.9, 84 + band * 0.7]
  }

  // four lines of sight to a pixel, so that thin marks come out as soft as a lens makes them
  const offsets = [0.25, 0.75]
  let o = 0
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++, o += 4) {
      let red = 0
      let green = 0
      let blue = 0
      for (const oy of offsets) {
        for (const ox of offsets) {
          const c = see(i + ox, j + oy)
          red += c[0]
          green += c[1]
          blue += c[2]
        }
      }
      data[o] = red / 4
      data[o + 1] = green / 4
      data[o + 2] = blue / 4
      data[o + 3] = 255
    }
  }
  return { data, width, height }
}
