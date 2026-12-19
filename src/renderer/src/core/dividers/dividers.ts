/**
 * Dividers that slot into each other crosswise, an egg-crate grid, sized to
 * the room inside a crate, a box or a drawer.
 *
 * Sizes are in millimetres, x along the length of the room, y across it from
 * the front and z up from its floor. Long dividers run along the length and
 * have their slots open at the top; cross dividers run across and have them
 * open at the bottom, so the cross dividers are pushed down over the long
 * ones. Each slot goes a little past the middle, so the two meet without
 * bottoming out and both stand on the floor.
 *
 * Parts are drawn at their true size, slots as wide as the material is thick.
 * The files grow them by half the kerf, so that the slots come out as wide as
 * the material, and shrink them by half the fit, so that a positive fit makes
 * every slot that much wider (dividerPieces).
 *
 * The ends either stand loose inside the walls, with a little play, or carry
 * a tab that goes through a slot cut in the wall. The slots for the walls are
 * drawn on a picture of each wall (wallSlots), to cut into the walls.
 */

import type { Piece } from '../crate/sheets'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, grow, regionArea, regionBounds } from '../shape/region'
import { cutStyle, guideStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type Vec3 = [number, number, number]

export type DividerEnds = 'loose' | 'slots'

/** How the room is shared out along one way: equal compartments, or a width for each but the last, which takes what is left. */
export type Spaces = { equal: number } | { widths: number[] }

export interface DividerOptions {
  /** the room inside the crate, box or drawer */
  room: { length: number; width: number; height: number }
  material: { thickness: number; kerf: number }
  /** play in every slot: 0 is snug, more is looser, less than 0 tighter */
  fit: number
  /** how far the tops of the dividers stay under the top of the room, so a lid still closes */
  lower: number
  /** the compartments along the length, and across */
  along: Spaces
  across: Spaces
  ends: DividerEnds
  /** room at each loose end, between the divider and the wall */
  play: number
  /** how thick the walls are, for the tabs that go through them */
  wall: number
}

export interface DividerPart {
  name: string
  /** flat, y upward, its box starting at 0,0 */
  face: Region
  width: number
  height: number
  count: number
}

export interface DividerPlace {
  part: number
  origin: Vec3
  u: Vec3
  v: Vec3
  w: Vec3
  /** cross dividers are the ones lifted to show how the grid goes together */
  cross: boolean
}

/** A wall with the slots to cut in it, as seen from inside: x along the wall from its inside corner, y up from the floor. */
export interface WallSlots {
  name: string
  /** how many walls take these slots */
  count: number
  /** the inside face of the wall, from the floor to the top of the room */
  width: number
  height: number
  slots: { x: number; y: number; width: number; height: number }[]
}

export interface Dividers {
  /** the compartments along the length and across, in millimetres */
  along: number[]
  across: number[]
  /** where the middle of each cross divider is along the length, and of each long divider across */
  xs: number[]
  ys: number[]
  height: number
  thickness: number
  parts: DividerPart[]
  places: DividerPlace[]
  walls: WallSlots[] | null
  warnings: string[]
  notes: string[]
}

/** The least material to leave beside a slot, and the least height of a divider. */
const LEAST = 6
/** Each slot goes this much past the middle, so the two dividers meet without bottoming out. */
const PAST = 0.3
/** Extra height a slot in a wall gets, so the tab goes in without force. */
const EASE = 0.3
/** Compartments narrower than this are hard to reach into. */
const NARROW = 20

const mm = (v: number): string => String(+v.toFixed(1))

/** The compartments one way across a room `total` wide, with dividers `t` thick between them. */
export function compartments(total: number, t: number, spaces: Spaces, way: string): number[] {
  if ('equal' in spaces) {
    const n = Math.round(spaces.equal)
    if (!(n >= 1 && n <= 30)) throw new Error(`Ask for 1 to 30 compartments ${way}.`)
    const each = (total - (n - 1) * t) / n
    if (each < 1) throw new Error(`${n} compartments do not fit ${way}.`)
    return Array.from({ length: n }, () => each)
  }
  const given = spaces.widths
  if (given.length > 29) throw new Error(`Ask for at most 30 compartments ${way}.`)
  if (given.some((w) => !(w > 0))) throw new Error(`Every compartment ${way} needs a width.`)
  const rest = total - given.reduce((a, b) => a + b, 0) - given.length * t
  if (rest < 1) throw new Error(`The compartments ${way} take ${mm(total - rest)} mm with the dividers between them, more than the ${mm(total)} mm there is.`)
  return [...given, rest]
}

/** Where the middle of each divider between the compartments is. */
function centres(spaces: number[], t: number): number[] {
  const out: number[] = []
  let x = 0
  for (let i = 0; i < spaces.length - 1; i++) {
    x += spaces[i]
    out.push(x + t / 2)
    x += t
  }
  return out
}

/**
 * A divider's outline: `length` long and `h` high, with slots `s` wide and `depth` deep at the
 * given places along it, open at the top or the bottom, and a tab `tab` long on each end between
 * `t0` and `t1` above its bottom, or none. x starts at the tip of the left tab.
 */
function outline(length: number, h: number, slots: number[], s: number, depth: number, top: boolean, tab: number, t0: number, t1: number): Ring {
  const ring: Ring = []
  const at = (x: number, y: number): void => {
    ring.push({ x: x + tab, y })
  }
  at(0, 0)
  if (!top) {
    for (const x of slots) {
      at(x - s / 2, 0)
      at(x - s / 2, depth)
      at(x + s / 2, depth)
      at(x + s / 2, 0)
    }
  }
  at(length, 0)
  if (tab > 0) {
    at(length, t0)
    at(length + tab, t0)
    at(length + tab, t1)
    at(length, t1)
  }
  at(length, h)
  if (top) {
    for (const x of [...slots].reverse()) {
      at(x + s / 2, h)
      at(x + s / 2, h - depth)
      at(x - s / 2, h - depth)
      at(x - s / 2, h)
    }
  }
  at(0, h)
  if (tab > 0) {
    at(0, t1)
    at(-tab, t1)
    at(-tab, t0)
    at(0, t0)
  }
  return ring
}

export function makeDividers(o: DividerOptions): Dividers {
  const t = o.material.thickness
  const { length: L, width: W, height: H } = o.room
  if (!(t > 0)) throw new Error('The material needs a thickness.')
  if (!(L > 0 && W > 0 && H > 0)) throw new Error('The room inside needs a length, a width and a height.')
  if (o.material.kerf >= t) throw new Error('The kerf is as wide as the material is thick: no slot is left to draw.')
  if (o.lower < 0) throw new Error('The dividers cannot stand higher than the room.')
  const along = compartments(L, t, o.along, 'along the length')
  const across = compartments(W, t, o.across, 'across')
  if (along.length === 1 && across.length === 1) throw new Error('Ask for more than one compartment, along the length or across.')
  const xs = centres(along, t)
  const ys = centres(across, t)
  const h = H - o.lower
  if (h < 2 * LEAST + 2 * PAST) throw new Error(`The dividers come out ${mm(h)} mm high, too low. Lower them less, or take a deeper room.`)

  const slots = o.ends === 'slots'
  if (slots && !(o.wall > 0)) throw new Error('Give the thickness of the walls, for the tabs that go through them.')
  if (!slots && !(o.play >= 0)) throw new Error('The play at the ends cannot be less than nothing.')
  const tab = slots ? o.wall : 0
  // a tab over the middle half of the divider, leaving the wall whole above and below it
  const t0 = h / 4
  const t1 = (3 * h) / 4
  // loose dividers stop short of the walls by the play; tabbed ones reach them and go through
  const lenL = slots ? L : L - 2 * o.play
  const lenW = slots ? W : W - 2 * o.play
  const start = slots ? 0 : o.play
  const depth = h / 2 + PAST

  const parts: DividerPart[] = []
  const places: DividerPlace[] = []
  if (ys.length > 0) {
    const face: Region = [outline(lenL, h, xs.map((x) => x - start), t, depth, true, tab, t0, t1)]
    parts.push({ name: 'Long divider', face, width: lenL + 2 * tab, height: h, count: ys.length })
    for (const y of ys) places.push({ part: parts.length - 1, origin: [start - tab, y - t / 2, 0], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0], cross: false })
  }
  if (xs.length > 0) {
    const face: Region = [outline(lenW, h, ys.map((y) => y - start), t, ys.length > 0 ? depth : 0, false, tab, t0, t1)]
    parts.push({ name: 'Cross divider', face, width: lenW + 2 * tab, height: h, count: xs.length })
    for (const x of xs) places.push({ part: parts.length - 1, origin: [x - t / 2, start - tab, 0], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0], cross: true })
  }

  // the slots in the walls: as wide as the divider, less the kerf the laser takes, plus the fit
  let walls: WallSlots[] | null = null
  if (slots) {
    const sw = t - o.material.kerf + o.fit
    const sh = t1 - t0 + EASE - o.material.kerf
    const cut = (x: number): { x: number; y: number; width: number; height: number } => ({ x: x - sw / 2, y: t0 - EASE / 2 + o.material.kerf / 2, width: sw, height: sh })
    walls = []
    if (xs.length > 0) walls.push({ name: 'Front and back', count: 2, width: L, height: H, slots: xs.map(cut) })
    if (ys.length > 0) walls.push({ name: 'Sides', count: 2, width: W, height: H, slots: ys.map(cut) })
  }

  const warnings: string[] = []
  const narrowest = Math.min(...along, ...across)
  if (narrowest < NARROW) warnings.push(`The narrowest compartment is ${mm(narrowest)} mm: hard to reach into with a finger.`)
  if (h - depth < LEAST && xs.length > 0 && ys.length > 0) warnings.push(`Only ${mm(h - depth)} mm is left beside each slot: the dividers break easily. Make them higher.`)
  if (slots && H - t1 < LEAST) warnings.push(`The slots in the walls come within ${mm(H - t1)} mm of the top of the room: the wall above them breaks easily.`)
  if (!slots && o.play < 0.2) warnings.push(`With ${mm(o.play)} mm of play at the ends the dividers may not go in: the walls are seldom quite straight.`)
  const notes: string[] = []
  if (xs.length > 0 && ys.length > 0) notes.push('Stand the long dividers in first, slots up, then push the cross dividers down over them.')
  if (slots) notes.push('Cut the wall slots into the walls before the box is put together: add them to the walls in the laser software, lining the outline up with the bottom and the inside corner of each wall.')
  return { along, across, xs, ys, height: h, thickness: t, parts, places, walls, warnings, notes }
}

/** Every divider to cut for a number of sets, grown for the kerf and the fit, as the crate maker's sheets take them. */
export function dividerPieces(d: Dividers, count: number, kerf: number, fit: number): Piece[] {
  const out: Piece[] = []
  for (const part of d.parts) {
    const grown = grow(part.face, kerf / 2 - fit / 2)
    const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
    const outline = grown.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y })))
    const piece = { name: part.name, outline, width: b.width, height: b.height, area: regionArea(part.face) }
    for (let i = 0; i < part.count * count; i++) out.push(piece)
  }
  return out
}

/** The dividers in their places for the 3D view, the cross dividers lifted `lift` to show how they go together. */
export function assembleDividers(d: Dividers, lift = 0): { face: Region; origin: Vec3; u: Vec3; v: Vec3; w: Vec3 }[] {
  return d.places.map((p) => ({ face: d.parts[p.part].face, origin: [p.origin[0], p.origin[1], p.origin[2] + (p.cross ? lift : 0)], u: p.u, v: p.v, w: p.w }))
}

/** How many dividers one set takes. */
export function dividerCount(d: Dividers): number {
  return d.parts.reduce((n, p) => n + p.count, 0)
}

/** Kept free round the walls in the wall slots file, and between them. */
const WALL_MARGIN = 5
const WALL_GAP = 8

/**
 * The slots to cut in the walls, one drawing a wall: the inside face of the wall in green, to
 * line up with the wall, and the slots in red. Walls are drawn as seen from inside, floor down.
 */
export function wallSlotsFile(walls: WallSlots[]): { group: FlatGroup; page: Rect } {
  const each = walls.flatMap((w) => Array.from({ length: w.count }, () => w))
  const width = Math.max(1, ...each.map((w) => w.width)) + 2 * WALL_MARGIN
  const guides: FlatNode[] = []
  const cuts: FlatNode[] = []
  let top = WALL_MARGIN
  for (const w of each) {
    const flip = (x: number, y: number): { x: number; y: number } => ({ x: WALL_MARGIN + x, y: top + w.height - y })
    const rect = (x: number, y: number, rw: number, rh: number): Ring => [flip(x, y), flip(x + rw, y), flip(x + rw, y + rh), flip(x, y + rh)]
    guides.push({ type: 'path', subpaths: regionToCurves([rect(0, 0, w.width, w.height)]), style: guideStyle() })
    cuts.push({ type: 'path', subpaths: regionToCurves(w.slots.map((s) => rect(s.x, s.y, s.width, s.height))), style: cutStyle() })
    top += w.height + WALL_GAP
  }
  const height = top - WALL_GAP + WALL_MARGIN
  return {
    group: {
      type: 'group',
      children: [
        { type: 'group', id: 'guide', label: 'Wall (do not cut)', children: guides },
        { type: 'group', id: 'cut', label: 'Cut', children: cuts }
      ]
    },
    page: { x: 0, y: 0, width, height }
  }
}
