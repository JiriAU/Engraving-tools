import * as THREE from 'three'
import type { Layout } from '../../../core/geometry/layout'
import { travelAt, travelInSection } from '../../../core/geometry/machine'
import { diameterInSection, zInSection } from '../../../core/geometry/profile'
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

/**
 * An SVG of the whole unrolled machine canvas: one turn wide, rim to base
 * tall, with the output drawn where the laser would put it. Artwork that runs
 * past one turn is repeated a turn to each side, as it would overlap itself.
 */
export function buildTextureSvg(group: FlatGroup, frame: TextureFrame, color: string): string {
  const width = frame.turn
  const height = frame.vMax - frame.vMin
  const body = (dx: number): string => {
    const m: Matrix = translate(width / 2 + dx, -frame.vMin)
    return serializeGroupContent(group, m, { recolor: color, minStroke: 0.25, decimals: 2 })
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `${body(0)}${body(-width)}${body(width)}</svg>`
  )
}
