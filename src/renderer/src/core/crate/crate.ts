/**
 * Stackable crates: an open box of five panels joined by finger joints along
 * every edge, worked out from a size and the material it is cut from.
 *
 * The crate is measured with x along its length, y across it from the front
 * and z up from the table. The two sides stand at the front and the back, the
 * two ends at the left and the right, and the base lies under them all. Where
 * two panels meet, a strip as thick as the material runs along the edge. The
 * strip is cut into lengths, and each length belongs to one of the two panels
 * (those are the fingers) or to neither (a pocket). A panel is its whole
 * rectangle less the lengths of its edges that are not its own, so two panels
 * can never fill the same place. The bottom corners, where three panels meet,
 * belong to the sides.
 *
 * To stack, each wall has tabs on its top edge, and its bottom edge has an
 * empty pocket in the same place: the tabs of the crate below go up into the
 * pockets of the crate above, the walls stand on each other, and the crate
 * cannot slide off.
 *
 * Panels are worked out as they come out of the material, flat, with y upward.
 * The files to cut grow them by half the kerf, which the laser burns away.
 */

import { type Region, type Ring, circle, grow, strokeRegion, subtract, unite } from '../shape/region'

export type HandlePlace = 'none' | 'ends' | 'all'
export type SlatPlace = 'none' | 'sides' | 'all'
export type PanelKind = 'side' | 'end' | 'base' | 'lid' | 'insert'

export interface CrateOptions {
  /** the size as measured, inside or outside, along x, y and z */
  length: number
  width: number
  height: number
  measure: 'inside' | 'outside'
  material: { thickness: number; kerf: number }
  /** play in every joint: 0 is snug, more is looser, less than 0 tighter */
  fit: number
  /** about how wide a finger is made */
  finger: number
  /** tabs on top of the walls, and pockets under them for the tabs of the crate below */
  stacking: boolean
  lid: boolean
  handles: HandlePlace
  /** a hand hole: its width and height, and the material left above it */
  handle: { width: number; height: number; fromTop: number }
  slats: SlatPlace
  /** boards on a slatted wall, from the bottom to the top */
  slatCount: number
  /** the gap between two boards */
  slatGap: number
}

export interface Size3 {
  length: number
  width: number
  height: number
}

export interface CratePanel {
  kind: PanelKind
  name: string
  /** how many one crate takes; the lid and its insert are one for the whole stack */
  count: number
  perCrate: boolean
  /** the panel as it comes out of the material: flat, y upward, its outer corner at 0,0. Tabs stand above its height. */
  face: Region
  /** its size without the tabs: along the crate and up, or for the base and the lid along and across */
  width: number
  height: number
}

export interface Crate {
  outside: Size3
  inside: Size3
  thickness: number
  /** what it holds, in litres */
  litres: number
  panels: CratePanel[]
  /** the tabs on the walls; null when the crate does not stack */
  tab: { width: number; height: number; pocket: number; sides: number[]; ends: number[] } | null
  /** the narrowest and the widest finger */
  fingers: { least: number; most: number }
  warnings: string[]
}

/** The least material to leave beside a hole, a pocket or the edge. */
const LEAST = 6
/** Room on each side of a tab in its pocket, so that a crate drops onto the one below without force. */
export const STACK_PLAY = 0.5
/** A tab is this much lower than its pocket is deep, so that the walls stand on each other and not on the tabs. */
const STACK_DROP = 0.5
/** Hand holes narrower than this pinch most hands; lower than HAND_HIGH, the fingers. */
const HAND_WIDE = 75
const HAND_HIGH = 25
/** A base wider than this many times the thickness can bow under a load. */
const SPAN = 100
/** A wall longer than this gets two stacking tabs instead of one. */
const TWO_TABS = 250
/** Room around the insert of a lid inside the walls, on every side. */
const INSERT_PLAY = 0.5

type Owner = 'side' | 'end' | 'base' | 'none'

interface Seg {
  from: number
  to: number
  owner: Owner
}

const box = (x: number, y: number, w: number, h: number): Ring => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

const mm = (v: number): string => String(+v.toFixed(1))

/**
 * A stretch cut into an odd number of equal fingers, as near the wanted width
 * as an odd number allows and never narrower than `least`. The first and the
 * last belong to `first`.
 */
function fingers(from: number, to: number, wanted: number, least: number, first: Owner, second: Owner): Seg[] {
  const length = to - from
  if (length <= 1e-9) return []
  let n = Math.max(1, Math.round(length / wanted))
  if (n % 2 === 0) n = Math.abs(length / (n - 1) - wanted) <= Math.abs(length / (n + 1) - wanted) ? n - 1 : n + 1
  while (n > 1 && length / n < least) n -= 2
  const w = length / n
  return Array.from({ length: n }, (_, i) => ({ from: from + i * w, to: i === n - 1 ? to : from + (i + 1) * w, owner: i % 2 === 0 ? first : second }))
}

/**
 * The strip along the bottom of a wall, which it shares with the base: the
 * corners at the two ends, a pocket at each tab, and fingers in between that
 * start and end with the base.
 */
function bottomJoint(length: number, t: number, corner: Owner, wall: Owner, centres: number[], pocket: number, wanted: number, made: Seg[]): Seg[] {
  const segs: Seg[] = [{ from: 0, to: t, owner: corner }]
  let at = t
  const run = (to: number): void => {
    const f = fingers(at, to, wanted, t, 'base', wall)
    made.push(...f)
    segs.push(...f)
  }
  for (const c of centres) {
    run(c - pocket / 2)
    segs.push({ from: c - pocket / 2, to: c + pocket / 2, owner: 'none' })
    at = c + pocket / 2
  }
  run(length - t)
  segs.push({ from: length - t, to: length, owner: corner })
  return segs
}

/** Where a stretch of an edge lies, reaching past the ends of the panel so that nothing is left at its edge. */
function reach(s: Seg, length: number): [number, number] {
  return [s.from <= 1e-9 ? -1 : s.from, s.to >= length - 1e-9 ? length + 1 : s.to]
}

/** A stadium: a hand hole with round ends. */
function stadium(cx: number, cy: number, w: number, h: number): Region {
  const r = Math.min(w, h) / 2
  if (w - 2 * r < 1e-6) return [circle(cx, cy, r)]
  return strokeRegion([{ x: cx - w / 2 + r, y: cy }, { x: cx + w / 2 - r, y: cy }], false, 2 * r, true)
}

/** A rectangle with its corners rounded a little, as a window between two boards. */
function windowRing(x: number, y: number, w: number, h: number): Region {
  const r = Math.min(2, h / 3)
  return grow([box(x + r, y + r, w - 2 * r, h - 2 * r)], r)
}

/** A tab on the top edge of a wall, its top corners cut off so that it finds its pocket. */
function tabRing(c: number, top: number, w: number, h: number): Ring {
  const ch = Math.min(1, h / 3)
  return [
    { x: c - w / 2, y: top - 1 },
    { x: c + w / 2, y: top - 1 },
    { x: c + w / 2, y: top + h - ch },
    { x: c + w / 2 - ch, y: top + h },
    { x: c - w / 2 + ch, y: top + h },
    { x: c - w / 2, y: top + h - ch }
  ]
}

function check(o: CrateOptions): void {
  const positive: [number, string][] = [
    [o.length, 'The crate needs a length.'],
    [o.width, 'The crate needs a width.'],
    [o.height, 'The crate needs a height.'],
    [o.material.thickness, 'The material needs a thickness.']
  ]
  for (const [value, message] of positive) if (!(value > 0)) throw new Error(message)
  if (!(o.material.kerf >= 0) || o.material.kerf > 2) throw new Error('The kerf has to be between 0 and 2 mm.')
  if (!(Math.abs(o.fit) <= 1)) throw new Error('The fit has to be between -1 and 1 mm.')
  if (!(o.finger >= o.material.thickness)) throw new Error(`The fingers have to be at least as wide as the material is thick, ${mm(o.material.thickness)} mm.`)
}

interface Wall {
  name: string
  length: number
  handle: boolean
  slats: boolean
}

/** The windows that leave boards with gaps between them. The top board is made higher when it has to hold a hand hole. */
function slatWindows(wall: Wall, height: number, t: number, o: CrateOptions): Region {
  const n = Math.round(o.slatCount)
  const gap = o.slatGap
  if (n < 2) throw new Error('A slatted wall needs at least two boards.')
  if (!(gap >= 2)) throw new Error('The gap between the boards has to be at least 2 mm.')
  const even = (height - (n - 1) * gap) / n
  const room = wall.handle ? o.handle.fromTop + o.handle.height + LEAST : 0
  const top = Math.max(even, room)
  const board = (height - top - (n - 1) * gap) / (n - 1)
  const least = Math.max(10, t + LEAST)
  if (board < least) {
    throw new Error(
      `With ${n} boards and gaps of ${mm(gap)} mm, the boards of the ${wall.name} come out ${mm(Math.max(0, board))} mm high${wall.handle ? ' under the one that holds the hand hole' : ''}. Use fewer boards or smaller gaps.`
    )
  }
  // the ends of every board stay joined by a post, which holds the corner joint
  const post = t + Math.max(12, 2 * t)
  const long = wall.length - 2 * post
  if (long < 20) throw new Error(`The ${wall.name} are too short for slats.`)
  const windows: Region = []
  for (let k = 0; k < n - 1; k++) windows.push(...windowRing(post, (k + 1) * board + k * gap, long, gap))
  return windows
}

/** Throws, in words for the user, when the numbers cannot make a crate. */
export function makeCrate(o: CrateOptions): Crate {
  check(o)
  const t = o.material.thickness
  const inside = o.measure === 'inside'
  const L = inside ? o.length + 2 * t : o.length
  const W = inside ? o.width + 2 * t : o.width
  const H = inside ? o.height + t : o.height
  const least = 4 * t + 2 * LEAST
  if (L < least || W < least) throw new Error(`The crate has to be at least ${mm(least)} mm long and wide on the outside, for this material.`)
  if (H < 3 * t + LEAST) throw new Error(`The crate has to be at least ${mm(3 * t + LEAST)} mm high on the outside, for this material.`)
  const warnings: string[] = []

  const sides: Wall = { name: 'sides', length: L, handle: o.handles === 'all', slats: o.slats !== 'none' }
  const ends: Wall = { name: 'ends', length: W, handle: o.handles !== 'none', slats: o.slats === 'all' }

  // the tabs, and where they stand along each wall
  let tab: Crate['tab'] = null
  const centres = (wall: Wall): number[] => {
    if (!o.stacking) return []
    const n = wall.handle || wall.length > TWO_TABS ? 2 : 1
    return Array.from({ length: n }, (_, i) => (wall.length * (2 * i + 1)) / (2 * n))
  }
  if (o.stacking) {
    const width = Math.min(30, Math.max(12, 4 * t))
    const pocket = width + 2 * STACK_PLAY
    tab = { width, height: t - Math.min(STACK_DROP, t / 4), pocket, sides: centres(sides), ends: centres(ends) }
    for (const [wall, at] of [
      [sides, tab.sides],
      [ends, tab.ends]
    ] as const) {
      if (at[0] - pocket / 2 < 2 * t + LEAST / 2) throw new Error(`The ${wall.name} are too short for stacking tabs. Make the crate ${wall === sides ? 'longer' : 'wider'}, or turn stacking off.`)
    }
  }

  // The three joints. The corner joint runs up each corner, from the table to the top, and starts and ends with the
  // sides, whose first finger holds the corner the three panels share.
  const made: Seg[] = []
  const corner = fingers(0, H, o.finger, t, 'side', 'end')
  made.push(...corner)
  const pocket = tab?.pocket ?? 0
  const along = bottomJoint(L, t, 'side', 'side', tab?.sides ?? [], pocket, o.finger, made)
  const across = bottomJoint(W, t, 'side', 'end', tab?.ends ?? [], pocket, o.finger, made)

  // hand holes
  const hand = o.handle
  const handHole = (wall: Wall): Region => {
    if (!wall.handle) return []
    if (!(hand.width > 0 && hand.height > 0)) throw new Error('The hand holes need a width and a height.')
    if (hand.width > wall.length - 2 * (t + LEAST)) throw new Error(`The hand holes are wider than the ${wall.name} leave room for. Make them narrower.`)
    if (hand.height > hand.width) throw new Error('A hand hole has to be wider than it is high.')
    if (hand.fromTop < LEAST) throw new Error(`Leave at least ${LEAST} mm of material above a hand hole.`)
    if (H - hand.fromTop - hand.height < t + LEAST) throw new Error(`The hand holes do not fit in the ${wall.name}: the crate is too low for them. Make them lower, or nearer the top.`)
    return stadium(wall.length / 2, H - hand.fromTop - hand.height / 2, hand.width, hand.height)
  }

  const wallFace = (wall: Wall, own: Owner, bottom: Seg[], tabs: number[]): Region => {
    const cuts: Region = []
    for (const s of corner) {
      if (s.owner === own) continue
      const [a, b] = reach(s, H)
      cuts.push(box(-1, a, t + 1, b - a), box(wall.length - t, a, t + 1, b - a))
    }
    for (const s of bottom) {
      if (s.owner === own) continue
      const [a, b] = reach(s, wall.length)
      cuts.push(box(a, -1, b - a, t + 1))
    }
    cuts.push(...handHole(wall))
    if (wall.slats) cuts.push(...slatWindows(wall, H, t, o))
    const body = subtract([box(0, 0, wall.length, H)], unite(cuts))
    return tab ? unite(body, tabs.map((c) => tabRing(c, H, tab.width, tab.height))) : body
  }

  const baseCuts: Region = []
  for (const s of along) {
    if (s.owner === 'base') continue
    const [a, b] = reach(s, L)
    baseCuts.push(box(a, -1, b - a, t + 1), box(a, W - t, b - a, t + 1))
  }
  for (const s of across) {
    if (s.owner === 'base') continue
    const [a, b] = reach(s, W)
    baseCuts.push(box(-1, a, t + 1, b - a), box(L - t, a, t + 1, b - a))
  }

  const panels: CratePanel[] = [
    { kind: 'side', name: 'Side', count: 2, perCrate: true, face: wallFace(sides, 'side', along, tab?.sides ?? []), width: L, height: H },
    { kind: 'end', name: 'End', count: 2, perCrate: true, face: wallFace(ends, 'end', across, tab?.ends ?? []), width: W, height: H },
    { kind: 'base', name: 'Base', count: 1, perCrate: true, face: subtract([box(0, 0, L, W)], unite(baseCuts)), width: L, height: W }
  ]

  if (o.lid) {
    const cuts: Region = []
    if (tab) {
      // notches in its edges for the tabs of the crate it lies on
      for (const c of tab.sides) cuts.push(box(c - tab.pocket / 2, -1, tab.pocket, t + 1), box(c - tab.pocket / 2, W - t, tab.pocket, t + 1))
      for (const c of tab.ends) cuts.push(box(-1, c - tab.pocket / 2, t + 1, tab.pocket), box(L - t, c - tab.pocket / 2, t + 1, tab.pocket))
    }
    if (o.handles !== 'none' && hand.width <= L - 2 * (t + LEAST) && hand.height <= W - 2 * (t + LEAST) && hand.height < hand.width) {
      cuts.push(...stadium(L / 2, W / 2, hand.width, hand.height))
    }
    panels.push({ kind: 'lid', name: 'Lid', count: 1, perCrate: false, face: subtract([box(0, 0, L, W)], unite(cuts)), width: L, height: W })
    if (!tab) {
      // Without tabs, a plate glued under the lid drops inside the walls and keeps it in place.
      const iw = L - 2 * t - 2 * INSERT_PLAY
      const ih = W - 2 * t - 2 * INSERT_PLAY
      const face = subtract([box(0, 0, iw, ih)], o.handles !== 'none' && hand.width <= iw - 2 * LEAST && hand.height <= ih - 2 * LEAST && hand.height < hand.width ? stadium(iw / 2, ih / 2, hand.width, hand.height) : [])
      panels.push({ kind: 'insert', name: 'Lid insert', count: 1, perCrate: false, face, width: iw, height: ih })
    }
  }

  const widths = made.map((s) => s.to - s.from)
  // held at all four edges, the base bows by its shorter span
  if (Math.min(L, W) > SPAN * t) {
    warnings.push(`The base is ${mm(Math.min(L, W))} mm across, over ${SPAN} times the thickness of the material, and can bow under a heavy load. Thicker material, or a smaller crate, is stiffer.`)
  }
  if (o.handles !== 'none' && (hand.width < HAND_WIDE || hand.height < HAND_HIGH)) {
    warnings.push(`Hand holes of ${mm(hand.width)} × ${mm(hand.height)} mm are tight for most hands. About 90 × 30 mm fits.`)
  }

  const inner = { length: L - 2 * t, width: W - 2 * t, height: H - t }
  return {
    outside: { length: L, width: W, height: H },
    inside: inner,
    thickness: t,
    litres: (inner.length * inner.width * inner.height) / 1e6,
    panels,
    tab,
    fingers: { least: Math.min(...widths), most: Math.max(...widths) },
    warnings
  }
}

/** How tall a stack of crates stands, with its lid or the tabs of the top crate. */
export function stackHeight(crate: Crate, count: number, lid: boolean): number {
  const top = lid ? crate.thickness : crate.tab ? crate.tab.height : 0
  return count * crate.outside.height + top
}

export type Vec3 = [number, number, number]

/** A panel in its place: its 0,0 at `origin`, its width along `u`, its height along `v` and its thickness along `w`. */
export interface PlacedPanel {
  kind: PanelKind
  face: Region
  origin: Vec3
  u: Vec3
  v: Vec3
  w: Vec3
  /** which crate it belongs to, from 0 at the bottom of the stack */
  level: number
}

/**
 * Every panel of a stack of crates in its place, in millimetres with z up and
 * the front left corner of the bottom crate at 0,0,0. `apart` pulls each panel
 * out from the middle of its crate by that much, to show how they go together,
 * and `lift` holds the lid that far above the top crate.
 */
export function assemble(crate: Crate, count: number, withLid: boolean, apart = 0, lift = 2 * apart): PlacedPanel[] {
  const { length: L, width: W, height: H } = crate.outside
  const t = crate.thickness
  const panel = (kind: PanelKind): CratePanel | undefined => crate.panels.find((p) => p.kind === kind)
  const X: Vec3 = [1, 0, 0]
  const Y: Vec3 = [0, 1, 0]
  const Z: Vec3 = [0, 0, 1]
  const out: PlacedPanel[] = []
  for (let level = 0; level < count; level++) {
    const z = level * H
    const side = panel('side')!.face
    const end = panel('end')!.face
    out.push(
      { kind: 'side', face: side, origin: [0, -apart, z], u: X, v: Z, w: Y, level },
      { kind: 'side', face: side, origin: [0, W - t + apart, z], u: X, v: Z, w: Y, level },
      { kind: 'end', face: end, origin: [-apart, 0, z], u: Y, v: Z, w: X, level },
      { kind: 'end', face: end, origin: [L - t + apart, 0, z], u: Y, v: Z, w: X, level },
      { kind: 'base', face: panel('base')!.face, origin: [0, 0, z - apart], u: X, v: Y, w: Z, level }
    )
  }
  const lid = panel('lid')
  if (withLid && lid && count > 0) {
    const top = count * H + lift
    out.push({ kind: 'lid', face: lid.face, origin: [0, 0, top], u: X, v: Y, w: Z, level: count - 1 })
    const insert = panel('insert')
    if (insert) out.push({ kind: 'insert', face: insert.face, origin: [(L - insert.width) / 2, (W - insert.height) / 2, top - t], u: X, v: Y, w: Z, level: count - 1 })
  }
  return out
}
