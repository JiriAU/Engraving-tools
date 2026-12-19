/**
 * A rectangular box of flat panels joined by finger joints along every edge
 * where two panels meet. Any of its six faces may be left out (an open top, an
 * open front), and the front may be lower than the rest (for a lid that slides
 * in over it).
 *
 * The box is measured with x along its length, y across it from the front and
 * z up from the table. Where two panels meet, a strip as thick as the material
 * runs along the edge; it is cut into lengths, each of which belongs to one of
 * the two panels. A panel is its whole rectangle less the lengths along its
 * edges that are not its own, so two panels never fill the same place.
 *
 * The rules, which are those of the crate maker made general:
 * - An upright edge (a front or back meeting a left or right) is fingers along
 *   its whole height, the first and the last the front's or the back's.
 * - A level edge (a wall meeting the bottom or the top) has a cube at each end
 *   and fingers between, the first and the last the bottom's or the top's.
 * - A cube where three faces meet belongs to the first of front, back, left,
 *   right, bottom and top that is there. That face always holds it by a finger
 *   or by an edge that meets nothing, so no corner is left hanging.
 *
 * Panels are worked out flat, as they come out of the material: x along the
 * panel's first axis and y along its second, its outer corner at 0,0.
 */

import { type Region, type Ring, subtract, unite } from '../shape/region'

export type Face = 'front' | 'back' | 'left' | 'right' | 'bottom' | 'top'
export type Axis = 0 | 1 | 2
export type Vec3 = [number, number, number]

/** Which faces get the corners, first to last. */
const PRIORITY: Face[] = ['front', 'back', 'left', 'right', 'bottom', 'top']

/** Each face: the axes its panel runs along (u, v), the axis it faces (n), and at which end of that axis it stands. */
export const FACES: Record<Face, { u: Axis; v: Axis; n: Axis; end: 0 | 1 }> = {
  front: { u: 0, v: 2, n: 1, end: 0 },
  back: { u: 0, v: 2, n: 1, end: 1 },
  left: { u: 1, v: 2, n: 0, end: 0 },
  right: { u: 1, v: 2, n: 0, end: 1 },
  bottom: { u: 0, v: 1, n: 2, end: 0 },
  top: { u: 0, v: 1, n: 2, end: 1 }
}

export interface JointedBoxOptions {
  /** outside sizes along x, y and z */
  size: Vec3
  thickness: number
  /** about how wide a finger is made */
  finger: number
  faces: Face[]
  /** the front stands only this high; the walls beside it go on up without a joint */
  frontHeight?: number
}

export interface JointedPanel {
  face: Face
  /** flat, its outer corner at 0,0 */
  region: Region
  width: number
  height: number
  /** where it goes: its 0,0 at `origin`, its width along `u`, its height along `v` and its thickness along `w` */
  origin: Vec3
  u: Vec3
  v: Vec3
  w: Vec3
  /** away from the middle of the box, to pull it out for a view of how it goes together */
  out: Vec3
}

export interface JointedBox {
  panels: JointedPanel[]
  /** the narrowest and the widest finger */
  fingers: { least: number; most: number }
}

interface Seg {
  from: number
  to: number
  owner: Face | null
}

const box = (x: number, y: number, w: number, h: number): Ring => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

const unit = (axis: Axis, sign = 1): Vec3 => {
  const v: Vec3 = [0, 0, 0]
  v[axis] = sign
  return v
}

/**
 * A stretch cut into an odd number of equal fingers, as near the wanted width
 * as an odd number allows and never narrower than `least`. The first and the
 * last belong to `first`.
 */
export function fingerSegs(from: number, to: number, wanted: number, least: number, first: Face, second: Face): Seg[] {
  const length = to - from
  if (length <= 1e-9) return []
  let n = Math.max(1, Math.round(length / wanted))
  if (n % 2 === 0) n = Math.abs(length / (n - 1) - wanted) <= Math.abs(length / (n + 1) - wanted) ? n - 1 : n + 1
  while (n > 1 && length / n < least) n -= 2
  const w = length / n
  return Array.from({ length: n }, (_, i) => ({ from: from + i * w, to: i === n - 1 ? to : from + (i + 1) * w, owner: i % 2 === 0 ? first : second }))
}

export function jointedBox(o: JointedBoxOptions): JointedBox {
  const t = o.thickness
  const S = o.size
  const has = new Set(o.faces)
  const frontHeight = Math.min(S[2], o.frontHeight ?? S[2])
  /** how far a face reaches along an axis in its plane */
  const extent = (f: Face, axis: Axis): number => (f === 'front' && axis === 2 ? frontHeight : S[axis])
  const faceAt = (axis: Axis, end: 0 | 1): Face => (Object.keys(FACES) as Face[]).find((f) => FACES[f].n === axis && FACES[f].end === end)!

  /** Whether a face is there and reaches a corner of the box (each coordinate 0 or 1 for its two ends). */
  const covers = (f: Face, corner: [0 | 1, 0 | 1, 0 | 1]): boolean => {
    if (!has.has(f)) return false
    const d = FACES[f]
    if (corner[d.n] !== d.end) return false
    return [d.u, d.v].every((axis) => corner[axis] === 0 || extent(f, axis) >= S[axis] - 1e-9)
  }
  const cubeOwner = (corner: [0 | 1, 0 | 1, 0 | 1]): Face | null => PRIORITY.find((f) => covers(f, corner)) ?? null

  /** The fingers where two faces meet, along the axis they share, as far as both reach. Computed once for each pair. */
  const joints = new Map<string, Seg[]>()
  const made: Seg[] = []
  const jointOf = (a: Face, b: Face, along: Axis, corner0: [0 | 1, 0 | 1, 0 | 1], corner1: [0 | 1, 0 | 1, 0 | 1]): Seg[] => {
    const key = [a, b].sort().join('|')
    const known = joints.get(key)
    if (known) return known
    const reach = Math.min(extent(a, along), extent(b, along))
    let segs: Seg[]
    if (along === 2) {
      // upright: fingers the whole way, starting and ending with the front or the back
      const wall = FACES[a].n === 1 ? a : b
      const other = wall === a ? b : a
      segs = fingerSegs(0, reach, o.finger, t, wall, other)
      made.push(...segs)
    } else {
      // level: a cube at each end, and fingers between that start with the bottom or the top
      const flat = FACES[a].n === 2 ? a : b
      const wall = flat === a ? b : a
      const inner = fingerSegs(t, reach - t, o.finger, t, flat, wall)
      made.push(...inner)
      segs = [{ from: 0, to: t, owner: cubeOwner(corner0) }, ...inner, { from: reach - t, to: reach, owner: cubeOwner(corner1) }]
    }
    joints.set(key, segs)
    return segs
  }

  const panels: JointedPanel[] = []
  for (const f of PRIORITY) {
    if (!has.has(f)) continue
    const d = FACES[f]
    const U = extent(f, d.u)
    const V = extent(f, d.v)
    const cuts: Ring[] = []
    // its four edges: across u at u = 0 and u = U, running along v; and across v, running along u
    for (const [across, along, end] of [
      [d.u, d.v, 0],
      [d.u, d.v, 1],
      [d.v, d.u, 0],
      [d.v, d.u, 1]
    ] as [Axis, Axis, 0 | 1][]) {
      const length = along === d.u ? U : V
      const other = faceAt(across, end)
      const cornerAt = (at: 0 | 1): [0 | 1, 0 | 1, 0 | 1] => {
        const c: [0 | 1, 0 | 1, 0 | 1] = [0, 0, 0]
        c[d.n] = d.end
        c[across] = end
        c[along] = at
        return c
      }
      // an edge inside the box's outline (the top of a lowered front) meets no other face
      const onOutline = end === 0 || (across === d.u ? U : V) >= S[across] - 1e-9
      let segs: Seg[] = []
      let open = 0
      if (has.has(other) && onOutline) {
        segs = jointOf(f, other, along, cornerAt(0), cornerAt(1))
        open = segs.length ? segs[segs.length - 1].to : 0
      }
      if (open < length - 1e-9) {
        // The rest of the edge meets nothing: it is the panel's own, but for a corner of the box that another
        // face holds. An edge inside the box's outline (the top of a lowered front) has no such corner: the
        // finger beside it is the panel's own.
        const corner = (at: 0 | 1): Face | null => (onOutline && (at === 0 || length >= S[along] - 1e-9) ? cubeOwner(cornerAt(at)) : f)
        const rest: Seg[] = open <= 1e-9 ? [{ from: 0, to: t, owner: corner(0) }] : []
        const from = open <= 1e-9 ? t : open
        if (from < length - t) rest.push({ from, to: length - t, owner: f })
        rest.push({ from: Math.max(from, length - t), to: length, owner: corner(1) })
        segs = [...segs, ...rest]
      }
      for (const s of segs) {
        if (s.owner === f || s.to - s.from <= 1e-9) continue
        const a = s.from <= 1e-9 ? -1 : s.from
        const b = s.to >= length - 1e-9 ? length + 1 : s.to
        // the strip along this edge, in the panel's own x (along u) and y (along v)
        const lo = end === 0 ? -1 : (across === d.u ? U : V) - t
        if (across === d.u) cuts.push(box(lo, a, t + 1, b - a))
        else cuts.push(box(a, lo, b - a, t + 1))
      }
    }
    const region = subtract([box(0, 0, U, V)], unite(cuts))
    const origin: Vec3 = [0, 0, 0]
    origin[d.n] = d.end === 0 ? 0 : S[d.n] - t
    panels.push({ face: f, region, width: U, height: V, origin, u: unit(d.u), v: unit(d.v), w: unit(d.n), out: unit(d.n, d.end === 0 ? -1 : 1) })
  }
  const widths = made.map((s) => s.to - s.from)
  return { panels, fingers: { least: widths.length ? Math.min(...widths) : 0, most: widths.length ? Math.max(...widths) : 0 } }
}
