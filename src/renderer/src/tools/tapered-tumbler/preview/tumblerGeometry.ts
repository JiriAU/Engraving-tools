import * as THREE from 'three'
import type { Layout } from '../../../core/geometry/layout'
import { travelAt, travelInSection } from '../../../core/geometry/machine'
import { type ProfileModel, diameterInSection, zInSection } from '../../../core/geometry/profile'
import { zoneRings } from '../../../core/geometry/zones'
import { serializeGroupContent } from '../../../core/svg/serialize'
import { type Matrix, translate } from '../../../core/svg/transform'
import type { FlatGroup } from '../../../core/svg/types'

/**
 * The 3D preview is a simulation of the rotary, not a drawing of the intended
 * result: the tumbler is textured with the laser output, and each point of the
 * surface looks up the texture exactly the way the machine addresses it
 * (rotation = canvas distance / reference circumference, travel along the tilt).
 */

export interface TextureFrame {
  /** one full turn in output millimetres */
  turn: number
  /** laser travel at the rim and at the base, in the output's v coordinate */
  vMin: number
  vMax: number
}

export function textureFrame(layout: Layout): TextureFrame {
  const { profile, tilt } = layout
  const origin = travelAt(profile, layout.sTop, tilt)
  const a = travelInSection(profile.sections[0], 0, tilt) - origin
  const last = profile.sections[profile.sections.length - 1]
  const b = travelInSection(last, profile.length, tilt) - origin
  return { turn: Math.PI * layout.dRef, vMin: Math.min(a, b), vMax: Math.max(a, b) }
}

const AROUND = 160
const ALONG = 24

/** Outer surface of the tumbler, with texture coordinates taken from the machine model. */
export function buildTumblerGeometry(layout: Layout): THREE.BufferGeometry {
  const { profile, tilt } = layout
  const frame = textureFrame(layout)
  const origin = travelAt(profile, layout.sTop, tilt)
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const yMid = profile.height / 2
  let base = 0

  for (const sec of profile.sections) {
    const cosB = Math.cos(sec.beta)
    const sinB = Math.sin(sec.beta)
    for (let i = 0; i <= ALONG; i++) {
      const s = sec.s0 + ((sec.s1 - sec.s0) * i) / ALONG
      const r = diameterInSection(sec, s) / 2
      const y = yMid - zInSection(sec, s)
      const v = travelInSection(sec, s, tilt) - origin
      const tv = 1 - (v - frame.vMin) / (frame.vMax - frame.vMin)
      for (let j = 0; j <= AROUND; j++) {
        // phi = 0 faces the viewer; positive phi is to the viewer's right
        const phi = -Math.PI + (2 * Math.PI * j) / AROUND
        const sin = Math.sin(phi)
        const cos = Math.cos(phi)
        positions.push(r * sin, y, r * cos)
        normals.push(cosB * sin, -sinB, cosB * cos)
        uvs.push(j / AROUND, tv)
      }
    }
    const row = AROUND + 1
    for (let i = 0; i < ALONG; i++) {
      for (let j = 0; j < AROUND; j++) {
        const a = base + i * row + j
        const b = a + row
        const c = a + 1
        const d = b + 1
        indices.push(a, b, c, b, d, c)
      }
    }
    base += (ALONG + 1) * row
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

/** Wall thickness of the tumbler as drawn, in millimetres. */
const WALL = 3
/** Rings along each part of the body, enough for the shading to fall off smoothly. */
const BODY_ALONG = 12

interface Ring {
  r: number
  y: number
  /** surface normal in the (radius, height) plane */
  nr: number
  ny: number
  /** brightness: the inside gets darker with depth so it reads as hollow */
  shade: number
}

/**
 * Everything that is not the engraved outside: the rounded lip, the inside
 * wall and floor, and the underside. With the outer surface this closes the
 * tumbler into a solid with a wall of a few millimetres.
 *
 * The rings run floor, inside wall, lip and then (after the outer surface)
 * underside, which keeps every face turned the same way as the outside.
 */
export function buildTumblerBodyGeometry(profile: ProfileModel): THREE.BufferGeometry {
  const wall = Math.min(WALL, profile.dMin * 0.12)
  const yTop = profile.height / 2
  // axial distance from the rim to the inside floor
  const floorZ = profile.height - Math.min(2 * wall, profile.height * 0.2)
  const inside = (z: number): number => 1 - 0.58 * Math.pow(Math.min(1, z / floorZ), 0.8)
  const strips: Ring[][] = []

  // Inside wall, from the floor up to the rim, one strip per section.
  const walls: Ring[][] = []
  for (const sec of profile.sections) {
    if (sec.z0 >= floorZ) break
    const sLow = sec.s0 + (Math.min(sec.z1, floorZ) - sec.z0) / sec.cosBeta
    const rings: Ring[] = []
    for (let i = 0; i <= BODY_ALONG; i++) {
      const s = sLow + ((sec.s0 - sLow) * i) / BODY_ALONG
      const z = zInSection(sec, s)
      rings.push({
        r: diameterInSection(sec, s) / 2 - wall,
        y: yTop - z,
        nr: -Math.cos(sec.beta),
        ny: Math.sin(sec.beta),
        shade: inside(z)
      })
    }
    walls.unshift(rings)
  }

  // Inside floor, from the centre out to the wall.
  const floorR = walls[0][0].r
  const floorShade = inside(floorZ)
  strips.push([
    { r: 0, y: yTop - floorZ, nr: 0, ny: 1, shade: floorShade * 0.3 },
    { r: floorR, y: yTop - floorZ, nr: 0, ny: 1, shade: floorShade * 0.4 }
  ])
  strips.push(...walls)

  // Lip: half a circle from the inside edge over the top to the outside edge.
  const rimR = profile.sections[0].d0 / 2
  const half = wall / 2
  const lip: Ring[] = []
  for (let i = 0; i <= BODY_ALONG; i++) {
    const a = Math.PI * (1 - i / BODY_ALONG)
    lip.push({ r: rimR - half + half * Math.cos(a), y: yTop + half * Math.sin(a), nr: Math.cos(a), ny: Math.sin(a), shade: 1 })
  }
  strips.push(lip)

  // Underside, from the edge in to the centre.
  const last = profile.sections[profile.sections.length - 1]
  strips.push([
    { r: last.d1 / 2, y: yTop - profile.height, nr: 0, ny: -1, shade: 0.8 },
    { r: 0, y: yTop - profile.height, nr: 0, ny: -1, shade: 0.8 }
  ])

  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const row = AROUND + 1
  let base = 0
  for (const rings of strips) {
    for (const ring of rings) {
      for (let j = 0; j <= AROUND; j++) {
        const phi = -Math.PI + (2 * Math.PI * j) / AROUND
        const sin = Math.sin(phi)
        const cos = Math.cos(phi)
        positions.push(ring.r * sin, ring.y, ring.r * cos)
        normals.push(ring.nr * sin, ring.ny, ring.nr * cos)
        colors.push(ring.shade, ring.shade, ring.shade)
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < AROUND; j++) {
        const a = base + i * row + j
        const b = a + row
        const c = a + 1
        const d = b + 1
        indices.push(a, b, c, b, d, c)
      }
    }
    base += rings.length * row
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

/**
 * An SVG of the whole unrolled machine canvas: one turn wide, rim to base
 * tall, with the output drawn where the laser would put it. Artwork that runs
 * past one turn is repeated a turn to each side, as it would overlap itself.
 * Output that is already cut at the seam needs no repeats.
 */
export function buildTextureSvg(group: FlatGroup, frame: TextureFrame, color: string, repeat = true, overlay = ''): string {
  const width = frame.turn
  const height = frame.vMax - frame.vMin
  const body = (dx: number): string => {
    const m: Matrix = translate(width / 2 + dx, -frame.vMin)
    return serializeGroupContent(group, m, { recolor: color, minStroke: 0.25, decimals: 2 })
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `${body(0)}${repeat ? body(-width) + body(width) : ''}${overlay}</svg>`
  )
}

/** The colour keep-out zones are marked in, in both previews. */
export const ZONE_COLOR = '#e5484d'

/**
 * The tumbler's keep-out zones as patches for the texture: where they are on the
 * tumbler itself, whatever the laser file is scaled to. Each is drawn a turn to
 * either side as well, so one across the back shows at both ends of the texture,
 * which meet there, without a line where they do.
 */
export function zoneOverlay(layout: Layout, frame: TextureFrame): string {
  const { profile, tilt } = layout
  const origin = travelAt(profile, layout.sTop, tilt)
  const half = frame.turn / 2
  const paths: string[] = []
  for (const placed of layout.zones) {
    const rings = zoneRings(profile, placed.zone, { perRadian: layout.dRef / 2, turn: frame.turn, tilt, origin, within: null })
    for (const ring of rings) {
      for (const shift of [-frame.turn, 0, frame.turn]) {
        const d = ring.map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x + half + shift).toFixed(2)} ${(p.y - frame.vMin).toFixed(2)}`).join('')
        paths.push(`<path d="${d}Z" fill="${ZONE_COLOR}" fill-opacity="0.5" stroke="${ZONE_COLOR}" stroke-width="0.6"/>`)
      }
    }
  }
  return paths.join('')
}
