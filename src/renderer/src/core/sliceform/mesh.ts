/**
 * Shapes to slice: triangle meshes read from STL files, and solids made in
 * the tool, given by a function that is below zero inside them. Each is cut
 * by a plane into closed outlines (sliceMesh, sliceSolid).
 */

import type { Pt } from '../bezier/cubic'
import type { Ring } from '../shape/region'

/** Triangles, nine numbers each: x, y, z of three corners. */
export interface Mesh {
  positions: Float32Array
}

export interface Box3 {
  min: [number, number, number]
  max: [number, number, number]
}

/** Read an STL file, binary or text. */
export function parseStl(bytes: Uint8Array): Mesh {
  if (bytes.byteLength >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const count = view.getUint32(80, true)
    if (84 + count * 50 === bytes.byteLength && count > 0) {
      const positions = new Float32Array(count * 9)
      for (let i = 0; i < count; i++) {
        const at = 84 + i * 50 + 12
        for (let k = 0; k < 9; k++) positions[i * 9 + k] = view.getFloat32(at + k * 4, true)
      }
      return { positions }
    }
  }
  const text = new TextDecoder().decode(bytes)
  if (!/^\s*solid/.test(text)) throw new Error('That is not an STL file.')
  const numbers: number[] = []
  const vertex = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g
  let m: RegExpExecArray | null
  while ((m = vertex.exec(text))) numbers.push(Number(m[1]), Number(m[2]), Number(m[3]))
  if (numbers.length < 9 || numbers.length % 9 !== 0 || numbers.some((n) => !Number.isFinite(n))) throw new Error('That STL file has no triangles that can be read.')
  return { positions: Float32Array.from(numbers) }
}

export function meshBounds(mesh: Mesh): Box3 {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const p = mesh.positions
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < min[k]) min[k] = p[i + k]
      if (p[i + k] > max[k]) max[k] = p[i + k]
    }
  }
  return { min, max }
}

/** The mesh turned so that its y is up (as many programs save) or left as it is, scaled by k and moved: its middle over 0,0, standing on z = 0. */
export function placeMesh(mesh: Mesh, yUp: boolean, size: number): Mesh {
  const src = mesh.positions
  const out = new Float32Array(src.length)
  for (let i = 0; i < src.length; i += 3) {
    if (yUp) {
      out[i] = src[i]
      out[i + 1] = -src[i + 2]
      out[i + 2] = src[i + 1]
    } else {
      out[i] = src[i]
      out[i + 1] = src[i + 1]
      out[i + 2] = src[i + 2]
    }
  }
  const b = meshBounds({ positions: out })
  const largest = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
  if (!(largest > 0)) throw new Error('The model has no size.')
  const k = size / largest
  const cx = (b.min[0] + b.max[0]) / 2
  const cy = (b.min[1] + b.max[1]) / 2
  for (let i = 0; i < out.length; i += 3) {
    out[i] = (out[i] - cx) * k
    out[i + 1] = (out[i + 1] - cy) * k
    out[i + 2] = (out[i + 2] - b.min[2]) * k
  }
  return { positions: out }
}

/** A segment of an outline in the plane of a slice. */
type Segment = [Pt, Pt]

/** Join segments end to end into closed rings, whichever way each runs. Ends that meet nothing are dropped, and counted. */
export function chain(segments: Segment[], grid = 1e-4): { rings: Ring[]; open: number } {
  const key = (p: Pt): string => `${Math.round(p.x / grid)},${Math.round(p.y / grid)}`
  const at = new Map<string, number[]>()
  segments.forEach((s, i) => {
    for (const end of [0, 1]) {
      const k = key(s[end])
      const list = at.get(k)
      if (list) list.push(i)
      else at.set(k, [i])
    }
  })
  const used = new Uint8Array(segments.length)
  const rings: Ring[] = []
  let open = 0
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue
    used[i] = 1
    const ring: Ring = [segments[i][0]]
    const startKey = key(segments[i][0])
    let end = segments[i][1]
    let closed = false
    for (let guard = 0; guard < segments.length; guard++) {
      const k = key(end)
      if (k === startKey) {
        closed = true
        break
      }
      const next = (at.get(k) ?? []).find((j) => !used[j])
      if (next === undefined) break
      used[next] = 1
      ring.push(end)
      const s = segments[next]
      end = key(s[0]) === k ? s[1] : s[0]
    }
    if (closed && ring.length >= 3) rings.push(ring)
    else open++
  }
  return { rings, open }
}

/** Which way a slice's plane runs: x = constant (seen with y across and z up) or y = constant (x across, z up). */
export type SliceAxis = 'x' | 'y'

/** The outlines where the plane `axis` = `at` cuts the mesh, in the slice's own across and up. */
export function sliceMesh(mesh: Mesh, axis: SliceAxis, at: number): { rings: Ring[]; open: number } {
  const p = mesh.positions
  const a = axis === 'x' ? 0 : 1
  const b = axis === 'x' ? 1 : 0
  const segments: Segment[] = []
  // a corner exactly on the plane is moved off it a hair, so every crossing is an edge's
  const side = (v: number): number => (v - at >= 0 ? v - at + 1e-9 : v - at)
  const cross = (i: number, j: number): Pt => {
    // the same edge gives the same point whichever triangle it is met from
    const [lo, hi] = p[i + a] < p[j + a] || (p[i + a] === p[j + a] && i < j) ? [i, j] : [j, i]
    const dl = side(p[lo + a])
    const dh = side(p[hi + a])
    const t = dl / (dl - dh)
    return { x: p[lo + b] + (p[hi + b] - p[lo + b]) * t, y: p[lo + 2] + (p[hi + 2] - p[lo + 2]) * t }
  }
  for (let i = 0; i < p.length; i += 9) {
    const d = [side(p[i + a]), side(p[i + 3 + a]), side(p[i + 6 + a])]
    const above = d.map((v) => v > 0)
    const count = above.filter(Boolean).length
    if (count === 0 || count === 3) continue
    // the corner alone on its side, and the edges from it to the other two
    const lone = above.findIndex((v) => (count === 1 ? v : !v))
    const n1 = (lone + 1) % 3
    const n2 = (lone + 2) % 3
    const q1 = cross(i + lone * 3, i + n1 * 3)
    const q2 = cross(i + lone * 3, i + n2 * 3)
    segments.push([q1, q2])
  }
  // which way the rings run does not matter: the slice is filled even-odd
  return chain(segments)
}

/** A solid given by a function below zero inside it, over a box. */
export interface Solid {
  inside: (x: number, y: number, z: number) => number
  box: Box3
}

/** The outlines where the plane cuts a solid, found on a grid `cells` across the larger side (marching squares). */
export function sliceSolid(solid: Solid, axis: SliceAxis, at: number, cells = 160): Ring[] {
  const u0 = axis === 'x' ? solid.box.min[1] : solid.box.min[0]
  const u1 = axis === 'x' ? solid.box.max[1] : solid.box.max[0]
  const v0 = solid.box.min[2]
  const v1 = solid.box.max[2]
  const step = Math.max(u1 - u0, v1 - v0) / cells
  // a cell's width of room outside the box, so every outline closes
  const nu = Math.ceil((u1 - u0) / step) + 3
  const nv = Math.ceil((v1 - v0) / step) + 3
  const U = (i: number): number => u0 - step + i * step
  const V = (j: number): number => v0 - step + j * step
  const f = new Float64Array(nu * nv)
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const v = axis === 'x' ? solid.inside(at, U(i), V(j)) : solid.inside(U(i), at, V(j))
      f[j * nu + i] = i === 0 || j === 0 || i === nu - 1 || j === nv - 1 ? Math.max(v, 1e-6) : v
    }
  }
  const val = (i: number, j: number): number => f[j * nu + i]
  // the crossing on an edge, worked out from the edge alone so both cells beside it agree
  const onH = (i: number, j: number): Pt => {
    const a = val(i, j)
    const b = val(i + 1, j)
    return { x: U(i) + (step * a) / (a - b), y: V(j) }
  }
  const onV = (i: number, j: number): Pt => {
    const a = val(i, j)
    const b = val(i, j + 1)
    return { x: U(i), y: V(j) + (step * a) / (a - b) }
  }
  const segments: Segment[] = []
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      const bl = val(i, j) < 0
      const br = val(i + 1, j) < 0
      const tr = val(i + 1, j + 1) < 0
      const tl = val(i, j + 1) < 0
      const c = (bl ? 1 : 0) | (br ? 2 : 0) | (tr ? 4 : 0) | (tl ? 8 : 0)
      if (c === 0 || c === 15) continue
      const bottom = (): Pt => onH(i, j)
      const top = (): Pt => onH(i, j + 1)
      const left = (): Pt => onV(i, j)
      const right = (): Pt => onV(i + 1, j)
      switch (c) {
        case 1: segments.push([left(), bottom()]); break
        case 2: segments.push([bottom(), right()]); break
        case 3: segments.push([left(), right()]); break
        case 4: segments.push([right(), top()]); break
        case 6: segments.push([bottom(), top()]); break
        case 7: segments.push([left(), top()]); break
        case 8: segments.push([top(), left()]); break
        case 9: segments.push([top(), bottom()]); break
        case 11: segments.push([top(), right()]); break
        case 12: segments.push([right(), left()]); break
        case 13: segments.push([right(), bottom()]); break
        case 14: segments.push([bottom(), left()]); break
        case 5:
        case 10: {
          // a saddle: the middle of the cell decides which corners join
          const mid = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 < 0
          if (c === 5) {
            if (mid) segments.push([left(), top()], [right(), bottom()])
            else segments.push([left(), bottom()], [right(), top()])
          } else {
            if (mid) segments.push([bottom(), left()], [top(), right()])
            else segments.push([bottom(), right()], [top(), left()])
          }
          break
        }
      }
    }
  }
  return chain(segments).rings
}

export type BuiltIn = 'sphere' | 'egg' | 'heart' | 'torus'

/** The solids made in the tool, about 2 across, before they are scaled to size and stood on z = 0. */
const SOLIDS: Record<BuiltIn, Solid> = {
  sphere: { inside: (x, y, z) => x * x + y * y + z * z - 1, box: { min: [-1, -1, -1], max: [1, 1, 1] } },
  egg: {
    // narrower towards the top
    inside: (x, y, z) => (x * x + y * y) / (0.72 * (1 - 0.18 * z)) ** 2 + z * z - 1,
    box: { min: [-0.9, -0.9, -1], max: [0.9, 0.9, 1] }
  },
  heart: {
    // Taubin's heart, standing up, flatter front to back
    inside: (x, y, z) => {
      const a = x * x + 2.25 * y * y + z * z - 1
      return a * a * a - x * x * z * z * z - 0.1125 * y * y * z * z * z
    },
    box: { min: [-1.25, -0.8, -1.05], max: [1.25, 0.8, 1.3] }
  },
  torus: {
    inside: (x, y, z) => {
      const r = Math.hypot(x, y) - 1
      return r * r + z * z - 0.45 * 0.45
    },
    box: { min: [-1.5, -1.5, -0.5], max: [1.5, 1.5, 0.5] }
  }
}

/** A solid made in the tool, `size` across at its largest, its middle over 0,0, standing on z = 0. */
export function builtInSolid(shape: BuiltIn, size: number): Solid {
  const s = SOLIDS[shape]
  const largest = Math.max(...[0, 1, 2].map((k) => s.box.max[k] - s.box.min[k]))
  const k = size / largest
  const cx = (s.box.min[0] + s.box.max[0]) / 2
  const cy = (s.box.min[1] + s.box.max[1]) / 2
  const z0 = s.box.min[2]
  return {
    inside: (x, y, z) => s.inside(x / k + cx, y / k + cy, z / k + z0),
    box: {
      min: [(s.box.min[0] - cx) * k, (s.box.min[1] - cy) * k, 0],
      max: [(s.box.max[0] - cx) * k, (s.box.max[1] - cy) * k, (s.box.max[2] - z0) * k]
    }
  }
}
