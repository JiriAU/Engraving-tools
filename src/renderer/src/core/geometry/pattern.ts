/**
 * Pattern wrap: where the copies of the shapes go on the tumbler.
 *
 * A copy is described on the surface itself: phi is the angle of its centre
 * around the tumbler (0 faces the viewer, positive to the viewer's right, the
 * seam is at +-pi) and s is the distance of its centre from the rim along the
 * surface. Each copy is later warped on its own, so its size here is its true
 * size on the tumbler.
 *
 * Everything random comes from hash01(seed, slot, channel). A slot is a place
 * in the layout (row and column, or the n-th shape), so a copy keeps its
 * random values when other settings change.
 *
 * The pattern may cover only part of the turn, centred on the front. No copy
 * then reaches past the ends of that part.
 *
 * When the shapes are to be kept apart, a layout holds no more places than
 * fit with the gap, and a copy whose random changes would bring it too close
 * to a neighbour gets less of them, down to none: at its own place, at the
 * common rotation and no larger than drawn, it always fits.
 *
 * Keep-out zones of the tumbler (a handle, a logo plate) are things no copy
 * may lie on. A copy that would is first given less of its random changes,
 * like one too close to a neighbour, and left out when its own place is in
 * the zone. Scatter looks for places away from them.
 */

import { hash01 } from '../random'
import { type ProfileModel, diameterAt, diameterRange } from './profile'

export type PatternLayoutKind = 'grid' | 'brick' | 'halfDrop' | 'scatter' | 'spiral'

export interface PatternShape {
  /** width divided by height */
  aspect: number
  /** size multiplier for this shape */
  scale: number
}

export interface PatternInput {
  /** surface distance from the rim to the top of the band */
  top: number
  /** surface distance from the base to the bottom of the band */
  bottom: number
  layout: PatternLayoutKind
  /** longest side of a shape on the tumbler, mm */
  size: number
  mapping: 'level' | 'sticker'
  /** grid layouts: shapes around the tumbler in the widest row */
  columns: number
  rows: number
  /** narrower rows keep the count (columns line up) or the spacing (fewer shapes) */
  rowFill: 'count' | 'spacing'
  /** brick and half-drop: how far every other row or column is moved, as a fraction of the pitch */
  shift: number
  /** scatter and spiral: number of shapes */
  count: number
  /** smallest distance between two shapes, mm */
  minGap: number
  /** the shapes are kept at least minGap apart; scatter always does this */
  keepApart: boolean
  /** how far around the tumbler the pattern goes, in degrees, centred on the front; 360 is a full wrap */
  arc: number
  /** spiral: turns around the tumbler between the top and the bottom of the band */
  turns: number
  /** spiral: which way the line runs going down the tumbler, seen from the front */
  spiralDir: 'right' | 'left'
  /** degrees, clockwise, for every shape */
  rotation: number
  /** shapes get smaller where the tumbler is narrower */
  shrink: boolean
  /** how several shapes take turns */
  order: 'sequence' | 'rows' | 'random'
  /** a shape across the back seam is cut in two, or left out */
  seam: 'split' | 'skip'
  random: {
    seed: number
    /** largest move of a shape, mm */
    position: number
    /** largest turn either way, degrees */
    rotation: number
    /** largest change of size either way, percent */
    size: number
    /** share of the shapes left out, percent */
    skip: number
  }
  shapes: PatternShape[]
}

export interface PatternCopy {
  /** the place in the layout this copy came from */
  slot: number
  /** index into the shapes */
  shape: number
  phi: number
  s: number
  /** diameter of the tumbler at the centre */
  d: number
  /** size of the shape on the tumbler, before rotation */
  width: number
  height: number
  /** radians, clockwise */
  rotation: number
  /** bounding box of the rotated shape */
  cellW: number
  cellH: number
}

export interface PatternResult {
  copies: PatternCopy[]
  /** places in the layout, before any were left out */
  requested: number
  /** shapes that found no room */
  unplaced: number
  /** grid layouts: free space between neighbours in mm, negative when they overlap */
  gaps: { aroundWide: number; aroundNarrow: number; rows: number | null } | null
  /** the shapes are taller than the band */
  tooTall: boolean
  /** the shapes are wider than the covered part of the turn */
  tooWide: boolean
  /** the counts used where fewer fit with the gap than were asked for; null when all fit */
  limited: { columns?: number; rows?: number; count?: number } | null
  /** shapes that got less of their random changes, to keep the gap */
  heldBack: number
  /** shapes left out because their place is in a keep-out zone */
  blocked: number
}

export const MAX_COPIES = 2000

const CH = { skip: 1, rotation: 2, size: 3, shape: 4, moveAngle: 5, moveLength: 6, candidate: 16 }
/**
 * How much of its random changes a copy keeps, tried in this order until it is clear of its
 * neighbours. Each step is about three quarters of the one before, so a copy ends up with at
 * least that much of what there is room for.
 */
const SHARES = [1, 0.75, 0.56, 0.42, 0.32, 0.24, 0.18, 0.13, 0.1, 0]
/** two shapes this much closer than the gap still count as apart, mm */
const TOLERANCE = 1e-6
/** kept free at each end of a partly covered turn, so that no curve is cut by the edge of the file, mm */
const INSET = 0.02
/** random places tried per scattered shape, in rounds; the first round with a free place ends the search */
const ROUND = 16
const ROUNDS = 4
/** when no random place is free, the band is searched on a grid of about this many places */
const SEARCH = 2500
/** scatter stops after this many shapes in a row found no room */
const GIVE_UP = 5
/** largest column count, so that row * COLS + column is a unique slot */
const COLS = 4096

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function whole(v: number, lo: number, hi: number): number {
  return clamp(Math.round(Number.isFinite(v) ? v : lo), lo, hi)
}

/** An angle brought into [-pi, pi). */
export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (2 * Math.PI)
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI
}

/** How much of the turn a pattern covers: the angle in radians, and whether that is all of it. */
export function patternArc(input: { arc?: number }): { angle: number; full: boolean } {
  const degrees = typeof input.arc === 'number' && Number.isFinite(input.arc) ? clamp(input.arc, 1, 360) : 360
  const full = degrees >= 360 - 1e-9
  return { angle: full ? 2 * Math.PI : (degrees * Math.PI) / 180, full }
}

/** Width and height of a shape whose longest side is `size` times the shape's own multiplier. */
export function shapeSize(shape: PatternShape, size: number): { w: number; h: number } {
  const aspect = shape.aspect > 0 && Number.isFinite(shape.aspect) ? shape.aspect : 1
  const long = size * (shape.scale > 0 && Number.isFinite(shape.scale) ? shape.scale : 1)
  return aspect >= 1 ? { w: long, h: long / aspect } : { w: long * aspect, h: long }
}

function cellOf(w: number, h: number, rotation: number): { cellW: number; cellH: number } {
  const c = Math.abs(Math.cos(rotation))
  const s = Math.abs(Math.sin(rotation))
  return { cellW: w * c + h * s, cellH: w * s + h * c }
}

interface Slot {
  slot: number
  phi: number
  s: number
  row: number
  col: number
}

interface Scene {
  profile: ProfileModel
  input: PatternInput
  shapes: PatternShape[]
  sTop: number
  sBottom: number
  /** diameter at which shrinking shapes have their full size: the largest in the band */
  dFull: number
  /** smallest diameter in the band */
  dMin: number
  /** the covered part of the turn in radians, centred on the front */
  arc: number
  /** the whole turn is covered */
  full: boolean
  /** distance the shapes keep from each other, mm */
  gap: number
  /** keep-out zones, as rectangles on the surface that no shape may lie on */
  blocks: PatternCopy[]
  /** distance the shapes keep from the zones: the gap when they are kept apart, otherwise none */
  blockGap: number
  /** set when a shape turns out wider than the covered part */
  tooWide: boolean
}

/** Whether a copy lies on a keep-out zone, or closer to one than the shapes are kept from them. */
function inZone(scene: Scene, copy: PatternCopy): boolean {
  for (const block of scene.blocks) {
    if (separation(copy, block, scene.blockGap) < scene.blockGap - TOLERANCE) return true
  }
  return false
}

function isSkipped(scene: Scene, slot: number): boolean {
  const skip = scene.input.random.skip
  return skip > 0 && hash01(scene.input.random.seed, slot, CH.skip) * 100 < skip
}

/**
 * How far from the front the centre of a shape may be for all of it to lie in
 * the covered part. The shape is widest, as an angle, where the tumbler is
 * narrowest under it; that holds for both placements. Negative when the shape
 * is wider than the covered part. No limit on a full wrap.
 */
function arcLimit(scene: Scene, s: number, cellW: number, cellH: number): number {
  if (scene.full) return Infinity
  const L = scene.profile.length
  const narrowest = diameterRange(scene.profile, clamp(s - cellH / 2, 0, L), clamp(s + cellH / 2, 0, L)).min
  return scene.arc / 2 - (cellW + 2 * INSET) / narrowest
}

/**
 * Shape, size and rotation of the copy in a slot, and its final place.
 *
 * `share` is how much of the random changes the copy gets: the move, the turn
 * and any growth (a copy made smaller stays smaller). At 0 the copy is at its
 * own place, at the common rotation and no larger than drawn.
 */
function dress(scene: Scene, slot: Slot, move: boolean, share = 1): PatternCopy {
  const { input, profile, shapes, sTop, sBottom } = scene
  const seed = input.random.seed
  const L = profile.length
  const n = shapes.length
  let shape = 0
  if (n > 1) {
    if (input.order === 'random') shape = Math.min(n - 1, Math.floor(hash01(seed, slot.slot, CH.shape) * n))
    else if (input.order === 'rows') shape = slot.row % n
    else shape = (slot.row + slot.col) % n
  }

  let change = ((2 * hash01(seed, slot.slot, CH.size) - 1) * clamp(input.random.size, 0, 95)) / 100
  if (change > 0) change *= share
  let factor = 1 + change
  if (input.shrink) factor *= diameterAt(profile, clamp(slot.s, 0, L)) / scene.dFull
  const base = shapeSize(shapes[shape], input.size)
  const width = base.w * factor
  const height = base.h * factor
  const rotation =
    ((input.rotation + (2 * hash01(seed, slot.slot, CH.rotation) - 1) * input.random.rotation * share) * Math.PI) / 180
  const { cellW, cellH } = cellOf(width, height, rotation)

  let s = slot.s
  let phi = slot.phi
  if (move && input.random.position > 0 && share > 0) {
    const angle = 2 * Math.PI * hash01(seed, slot.slot, CH.moveAngle)
    const length = input.random.position * share * Math.sqrt(hash01(seed, slot.slot, CH.moveLength))
    s += length * Math.sin(angle)
    phi += (2 * length * Math.cos(angle)) / diameterAt(profile, clamp(s, 0, L))
  }
  // the whole shape stays inside the band
  const lo = sTop + cellH / 2
  const hi = sBottom - cellH / 2
  s = lo <= hi ? clamp(s, lo, hi) : (sTop + sBottom) / 2
  // and inside the covered part of the turn
  if (scene.full) {
    phi = wrapAngle(phi)
  } else {
    const limit = arcLimit(scene, s, cellW, cellH)
    if (limit < 0) scene.tooWide = true
    phi = limit < 0 ? 0 : clamp(phi, -limit, limit)
  }
  return {
    slot: slot.slot,
    shape,
    phi,
    s,
    d: diameterAt(profile, clamp(s, 0, L)),
    width,
    height,
    rotation,
    cellW,
    cellH
  }
}

function corners(c: PatternCopy, x: number, y: number): [number, number][] {
  const cos = Math.cos(c.rotation)
  const sin = Math.sin(c.rotation)
  const hw = c.width / 2
  const hh = c.height / 2
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ].map(([px, py]) => [x + px * cos - py * sin, y + px * sin + py * cos])
}

function pointToSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const ex = b[0] - a[0]
  const ey = b[1] - a[1]
  const len2 = ex * ex + ey * ey
  const t = len2 > 0 ? clamp(((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / len2, 0, 1) : 0
  return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey)
}

/**
 * The largest gap between the shadows of two rectangles along their side
 * directions. Not positive: they overlap, by that depth. Positive: they are
 * apart by at least that much (corner to corner they can be further).
 */
function shadowGap(a: PatternCopy, b: PatternCopy, dx: number, dy: number): number {
  const ca = Math.cos(a.rotation)
  const sa = Math.sin(a.rotation)
  const cb = Math.cos(b.rotation)
  const sb = Math.sin(b.rotation)
  // how the sides of one lie against the sides of the other
  const c = Math.abs(ca * cb + sa * sb)
  const k = Math.abs(sa * cb - ca * sb)
  const aw = a.width / 2
  const ah = a.height / 2
  const bw = b.width / 2
  const bh = b.height / 2
  return Math.max(
    Math.abs(dx * ca + dy * sa) - (aw + bw * c + bh * k),
    Math.abs(dy * ca - dx * sa) - (ah + bw * k + bh * c),
    Math.abs(dx * cb + dy * sb) - (bw + aw * c + ah * k),
    Math.abs(dy * cb - dx * sb) - (bh + aw * k + ah * c)
  )
}

/**
 * Free distance between two copies on the surface, treating each as its
 * rotated rectangle. Negative when they overlap, by how deep.
 *
 * With `enough` the answer only has to tell whether they are at least that far
 * apart: a smaller number that already settles it may be returned.
 */
export function separation(a: PatternCopy, b: PatternCopy, enough = Infinity): number {
  const dx = (wrapAngle(b.phi - a.phi) * (a.d + b.d)) / 4
  const dy = b.s - a.s
  const gap = shadowGap(a, b, dx, dy)
  if (gap <= 0 || gap >= enough) return gap
  // Apart: the nearest points are a corner of one and a side of the other.
  const ca = corners(a, 0, 0)
  const cb = corners(b, dx, dy)
  let nearest = Infinity
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      nearest = Math.min(nearest, pointToSegment(ca[i], cb[j], cb[(j + 1) % 4]), pointToSegment(cb[i], ca[j], ca[(j + 1) % 4]))
    }
  }
  return nearest
}

function radius(c: PatternCopy): number {
  return Math.hypot(c.width, c.height) / 2
}

/** How many copies overlap at least one other copy. */
export function countOverlaps(copies: PatternCopy[], tolerance = 0.01): number {
  const order = copies.map((_, i) => i).sort((i, j) => copies[i].s - copies[j].s)
  const radii = copies.map(radius)
  const rMax = radii.reduce((m, r) => Math.max(m, r), 0)
  const hit = new Uint8Array(copies.length)
  for (let x = 0; x < order.length; x++) {
    const i = order[x]
    const a = copies[i]
    for (let y = x + 1; y < order.length; y++) {
      const j = order[y]
      const b = copies[j]
      if (b.s - a.s > radii[i] + rMax) break
      if (hit[i] && hit[j]) continue
      const dx = (wrapAngle(b.phi - a.phi) * (a.d + b.d)) / 4
      if (Math.hypot(dx, b.s - a.s) >= radii[i] + radii[j]) continue
      if (separation(a, b) < -tolerance) {
        hit[i] = 1
        hit[j] = 1
      }
    }
  }
  let n = 0
  for (const h of hit) n += h
  return n
}

/** Largest cell of any shape at the common rotation, without random changes. */
function largestCell(scene: Scene): { w: number; h: number } {
  const rotation = (scene.input.rotation * Math.PI) / 180
  let w = 0
  let h = 0
  for (const shape of scene.shapes) {
    const size = shapeSize(shape, scene.input.size)
    const cell = cellOf(size.w, size.h, rotation)
    w = Math.max(w, cell.cellW)
    h = Math.max(h, cell.cellH)
  }
  return { w, h }
}

interface Places {
  slots: Slot[]
  gaps: PatternResult['gaps']
  tooTall: boolean
  limited: PatternResult['limited']
}

function gridSlots(scene: Scene): Places {
  const { input, profile, sTop, sBottom, full } = scene
  const L = profile.length
  const brick = input.layout === 'brick'
  const halfDrop = input.layout === 'halfDrop'
  const keep = input.keepApart
  let rows = whole(input.rows, 1, 400)
  let columns = whole(input.columns, 1, COLS - 2)
  // an odd count would put two columns of the same kind side by side at the seam
  const even = halfDrop && full
  if (even && columns > 1 && columns % 2 === 1) columns += 1
  const asked = { columns, rows }
  const shift = brick || halfDrop ? clamp(input.shift, 0, 1) : 0
  const drop = halfDrop ? shift : 0

  const cell = largestCell(scene)
  const height = sBottom - sTop
  const tooTall = height < cell.h - 1e-9
  if (keep) {
    // no more rows than leave the gap between them
    const fit = tooTall ? 1 : Math.floor((height - cell.h) / (cell.h + scene.gap) - drop + 1e-9) + 1
    rows = Math.min(rows, Math.max(1, fit))
  }
  const steps = rows - 1 + drop
  const spread = !tooTall && steps > 1e-9
  // the first and the last row touch the edges of the band
  const pitchS = spread ? (height - cell.h) / steps : 0
  const first = spread ? sTop + cell.h / 2 : (sTop + sBottom) / 2

  const rowS: number[] = []
  const rowD: number[] = []
  for (let r = 0; r < rows; r++) {
    rowS.push(first + r * pitchS)
    rowD.push(diameterAt(profile, clamp(rowS[r], 0, L)))
  }
  const wide = rowD.indexOf(Math.max(...rowD))
  const narrow = rowD.indexOf(Math.min(...rowD))
  const dWide = rowD[wide]

  /** The most shapes that keep the gap in a row, and lie inside a partly covered turn. */
  const room = (r: number): number => {
    const lower = halfDrop ? rowS[r] + drop * pitchS : rowS[r]
    const d = Math.min(rowD[r], diameterAt(profile, clamp(lower, 0, L)))
    let n = Math.floor((scene.arc * d) / 2 / (cell.w + scene.gap) + 1e-9)
    if (!full) {
      // half the spacing must take half of the first and of the last shape
      const limit = Math.min(arcLimit(scene, rowS[r], cell.w, cell.h), arcLimit(scene, lower, cell.w, cell.h))
      n = Math.min(n, limit > 0 ? Math.floor(scene.arc / (scene.arc - 2 * limit) + 1e-9) : 1)
    }
    return Math.max(1, n)
  }
  if (keep && (input.rowFill !== 'spacing' || halfDrop)) {
    // the columns line up, so the tightest row decides for all of them
    for (let r = 0; r < rows; r++) columns = Math.min(columns, room(r))
    if (even && columns > 1 && columns % 2 === 1) columns -= 1
  }
  const perRow = (r: number): number => {
    const n = input.rowFill === 'spacing' && !halfDrop ? Math.max(1, Math.round((columns * rowD[r]) / dWide)) : columns
    return keep ? Math.min(n, room(r)) : n
  }

  const counts = rowD.map((_, r) => perRow(r))
  const total = counts.reduce((sum, n) => sum + n, 0)
  if (total > MAX_COPIES) {
    throw new Error(`That is ${total} shapes. The most a pattern can have is ${MAX_COPIES}.`)
  }

  const slots: Slot[] = []
  for (let r = 0; r < rows; r++) {
    const n = counts[r]
    const moved = brick && r % 2 === 1
    // On a full wrap, moving every row back by half the shift keeps the seam in a gap in both
    // kinds of row. A partly covered turn has no seam, and its rows start half a space in.
    const offset = 0.5 + (full ? (brick ? (moved ? shift : 0) - shift / 2 : 0) : moved ? shift : 0)
    for (let j = 0; j < n; j++) {
      const s = rowS[r] + (j % 2 === 1 ? drop * pitchS : 0)
      const phi = full
        ? wrapAngle(-Math.PI + ((j + offset) * 2 * Math.PI) / n)
        : -scene.arc / 2 + ((j + offset) * scene.arc) / n
      // the last place of a moved row may lie past the end of the covered part
      if (!full && moved && Math.abs(phi) > arcLimit(scene, s, cell.w, cell.h) + 1e-9) continue
      slots.push({ slot: r * COLS + j, phi, s, row: r, col: j })
    }
  }
  const gaps = {
    aroundWide: (scene.arc * dWide) / 2 / counts[wide] - cell.w,
    aroundNarrow: (scene.arc * rowD[narrow]) / 2 / counts[narrow] - cell.w,
    rows: spread ? pitchS - cell.h : null
  }
  const limited: NonNullable<PatternResult['limited']> = {}
  if (counts[wide] < asked.columns) limited.columns = counts[wide]
  if (rows < asked.rows) limited.rows = rows
  return { slots, gaps, tooTall, limited: Object.keys(limited).length > 0 ? limited : null }
}

/** An angle brought into [-half, half). */
function within(a: number, half: number): number {
  if (!(half > 0)) return 0
  const t = (a + half) % (2 * half)
  return (t < 0 ? t + 2 * half : t) - half
}

function spiralSlots(scene: Scene, count: number): { slots: Slot[]; tooTall: boolean } {
  const { input, profile, sTop, sBottom, full } = scene
  const L = profile.length
  const cell = largestCell(scene)
  const tooTall = sBottom - sTop < cell.h - 1e-9
  const mid = (sTop + sBottom) / 2
  const sA = tooTall ? mid : sTop + cell.h / 2
  const sB = tooTall ? mid : sBottom - cell.h / 2
  // On a partly covered turn the line stays far enough from both ends for the shapes to lie
  // inside, and one turn is one pass across.
  const reach = full ? Math.PI : Math.max(0, scene.arc / 2 - (cell.w + 2 * INSET) / scene.dMin)
  const total = 2 * reach * (Number.isFinite(input.turns) ? input.turns : 0) * (input.spiralDir === 'left' ? -1 : 1)

  // length of the line up to each sample, so the shapes can be spaced evenly along it
  const N = 512
  const length = [0]
  for (let k = 1; k <= N; k++) {
    const s = sA + ((k - 0.5) / N) * (sB - sA)
    const r = diameterAt(profile, clamp(s, 0, L)) / 2
    length.push(length[k - 1] + Math.hypot((sB - sA) / N, (r * total) / N))
  }
  const lineLength = length[N]

  const slots: Slot[] = []
  let k = 1
  for (let i = 0; i < count; i++) {
    const even = count === 1 ? 0.5 : i / (count - 1)
    let t = even
    if (lineLength > 1e-9) {
      const target = even * lineLength
      while (k < N && length[k] < target) k++
      const span = length[k] - length[k - 1]
      t = (k - 1 + (span > 1e-12 ? (target - length[k - 1]) / span : 0)) / N
    }
    slots.push({ slot: i, phi: full ? wrapAngle(total * t) : within(total * t, reach), s: sA + t * (sB - sA), row: i, col: 0 })
  }
  return { slots, tooTall }
}

/** The spiral, with no more shapes than keep the gap from their neighbours along the line. */
function spiralPlaces(scene: Scene): Places {
  const { input, profile } = scene
  const asked = whole(input.count, 1, MAX_COPIES)
  let count = asked
  if (input.keepApart && asked > 1) {
    const cell = largestCell(scene)
    const L = profile.length
    const fits = (n: number): boolean => {
      let before: PatternCopy | null = null
      for (const slot of spiralSlots(scene, n).slots) {
        // the largest shape, upright, stands for whatever ends up in the place
        const box: PatternCopy = {
          slot: slot.slot,
          shape: 0,
          phi: slot.phi,
          s: slot.s,
          d: diameterAt(profile, clamp(slot.s, 0, L)),
          width: cell.w,
          height: cell.h,
          rotation: 0,
          cellW: cell.w,
          cellH: cell.h
        }
        if (before && separation(before, box, scene.gap) < scene.gap - TOLERANCE) return false
        before = box
      }
      return true
    }
    if (!fits(count)) {
      // fewer shapes are further apart, so the largest count that fits is found by halving
      let yes = 1
      let no = count
      while (no - yes > 1) {
        const mid = (yes + no) >> 1
        if (fits(mid)) yes = mid
        else no = mid
      }
      count = yes
    }
  }
  return { ...spiralSlots(scene, count), gaps: null, limited: count < asked ? { count } : null }
}

/**
 * Calls `visit` once for every two copies whose centres may be within `reach`
 * of each other. The band is divided into boxes at least that large, joined up
 * around the tumbler, so each copy is only compared with those in the boxes
 * around its own.
 */
function eachNearPair(scene: Scene, copies: PatternCopy[], reach: number, visit: (i: number, j: number) => void): void {
  const height = Math.max(scene.sBottom - scene.sTop, 1e-9)
  const nS = Math.max(1, Math.floor(height / reach))
  const nPhi = Math.max(1, Math.floor((Math.PI * scene.dMin) / reach))
  const place = (c: PatternCopy): [number, number] => [
    clamp(Math.floor(((c.s - scene.sTop) / height) * nS), 0, nS - 1),
    clamp(Math.floor(((c.phi + Math.PI) / (2 * Math.PI)) * nPhi), 0, nPhi - 1)
  ]
  const boxes = new Map<number, number[]>()
  copies.forEach((c, i) => {
    const [bs, bp] = place(c)
    const list = boxes.get(bs * nPhi + bp)
    if (list) list.push(i)
    else boxes.set(bs * nPhi + bp, [i])
  })
  copies.forEach((c, i) => {
    const [bs, bp] = place(c)
    for (let a = Math.max(0, bs - 1); a <= Math.min(nS - 1, bs + 1); a++) {
      // with fewer than three boxes around, each is visited once
      for (let k = nPhi < 3 ? 0 : -1; k <= (nPhi < 3 ? nPhi - 1 : 1); k++) {
        const list = boxes.get(a * nPhi + (nPhi < 3 ? k : (bp + k + nPhi) % nPhi))
        if (list) for (const j of list) if (j > i) visit(i, j)
      }
    }
  })
}

/**
 * The copies in their places. When the shapes are kept apart, two copies that
 * come closer than the gap both get less of their random changes, a step at a
 * time, until they are clear of each other. Copies still too close with no
 * random changes left are in each other's way at their own places, as the
 * turns of a spiral can be: going through the places in order, a copy too
 * close to one already kept is left out.
 */
function settle(scene: Scene, places: Slot[]): { copies: PatternCopy[]; unplaced: number; heldBack: number; blocked: number } {
  const slots = places.filter((slot) => !isSkipped(scene, slot.slot))
  const asked = slots.map((slot) => dress(scene, slot, true))
  const apart = scene.input.keepApart && asked.length >= 2
  const zones = scene.blocks.length > 0
  if (!apart && !zones) return { copies: asked, unplaced: 0, heldBack: 0, blocked: 0 }

  const copies = asked.slice()
  const n = copies.length
  const gap = scene.gap
  const reach = 2 * copies.reduce((m, c) => Math.max(m, radius(c)), 0) + gap + TOLERANCE
  const tooClose = (i: number, j: number): boolean => separation(copies[i], copies[j], gap) < gap - TOLERANCE

  const last = SHARES.length - 1
  const level = new Uint8Array(n)
  let changed = new Uint8Array(n).fill(1)
  for (;;) {
    const step = new Uint8Array(n)
    let any = false
    if (apart) {
      eachNearPair(scene, copies, reach, (i, j) => {
        // only a copy that has changed can have come too close to another
        if (!changed[i] && !changed[j]) return
        if ((level[i] === last && level[j] === last) || !tooClose(i, j)) return
        if (level[i] < last) step[i] = 1
        if (level[j] < last) step[j] = 1
        any = true
      })
    }
    if (zones) {
      // the zones stay where they are, so only a copy that has changed is looked at again
      for (let i = 0; i < n; i++) {
        if (!changed[i] || step[i] || level[i] === last || !inZone(scene, copies[i])) continue
        step[i] = 1
        any = true
      }
    }
    if (!any) break
    for (let i = 0; i < n; i++) {
      if (!step[i]) continue
      level[i]++
      copies[i] = dress(scene, slots[i], true, SHARES[level[i]])
    }
    changed = step
  }

  // A copy still on a zone has its own place there, and is left out before the others are looked at.
  const gone = new Uint8Array(n)
  let blocked = 0
  if (zones) {
    for (let i = 0; i < n; i++) {
      if (!inZone(scene, copies[i])) continue
      gone[i] = 1
      blocked++
    }
  }
  const against: number[][] = copies.map(() => [])
  if (apart) {
    eachNearPair(scene, copies, reach, (i, j) => {
      if (gone[i] || gone[j] || !tooClose(i, j)) return
      against[i].push(j)
      against[j].push(i)
    })
  }
  let unplaced = 0
  let heldBack = 0
  const kept: PatternCopy[] = []
  for (let i = 0; i < n; i++) {
    if (gone[i]) continue
    if (against[i].some((j) => j < i && !gone[j])) {
      gone[i] = 1
      unplaced++
      continue
    }
    const c = copies[i]
    const a = asked[i]
    kept.push(c)
    // a copy with nothing random to give up was not held back
    if (c.phi !== a.phi || c.s !== a.s || c.rotation !== a.rotation || c.width !== a.width) heldBack++
  }
  return { copies: kept, unplaced, heldBack, blocked }
}

/** A prime that does not divide n, for visiting n places in a scrambled order. */
function stride(n: number): number {
  for (const p of [7919, 7907, 7901, 7883, 7879]) if (n % p !== 0) return p
  return 1
}

/**
 * Scatter: every shape tries a number of random places and takes the one
 * furthest from the shapes already placed, as long as it keeps the minimum
 * gap. That spreads the shapes evenly instead of leaving clumps and holes.
 * When the band is nearly full and no random place is free, the whole band is
 * searched on a grid, so a shape is only reported as not fitting when there
 * really is no room left for it.
 *
 * The band is divided into boxes at least as large as the reach of a shape,
 * so a place is only compared with the shapes in the boxes around it.
 */
function scatter(scene: Scene): { copies: PatternCopy[]; requested: number; unplaced: number; tooTall: boolean } {
  const { input, profile, shapes, sTop, sBottom } = scene
  const seed = input.random.seed
  const L = profile.length
  const count = whole(input.count, 1, MAX_COPIES)
  const minGap = Math.max(0, Number.isFinite(input.minGap) ? input.minGap : 0)
  const range = diameterRange(profile, clamp(sTop, 0, L), clamp(sBottom, 0, L))
  const dMax = range.max

  // No two shapes whose centres are further apart than this can be closer than the minimum gap.
  let reach = minGap
  for (const shape of shapes) {
    const size = shapeSize(shape, input.size)
    reach = Math.max(reach, Math.hypot(size.w, size.h) * (1 + clamp(input.random.size, 0, 95) / 100) + minGap)
  }
  const height = Math.max(sBottom - sTop, 1e-9)
  const nS = Math.max(1, Math.floor(height / reach))
  const nPhi = Math.max(1, Math.floor((Math.PI * range.min) / reach))
  const boxes = new Map<number, number[]>()
  const boxOf = (phi: number, s: number): [number, number] => [
    clamp(Math.floor(((s - sTop) / height) * nS), 0, nS - 1),
    Math.min(nPhi - 1, Math.floor(((phi + Math.PI) / (2 * Math.PI)) * nPhi))
  ]

  const placed: PatternCopy[] = []
  const radii: number[] = []
  /** below this many shapes every one of them is looked at, which gives the most even spread */
  const ALL = 64
  let unplaced = 0
  let tooTall = false
  let failures = 0

  for (let i = 0; i < count; i++) {
    if (isSkipped(scene, i)) continue
    if (failures >= GIVE_UP) {
      unplaced++
      continue
    }
    // shape, size and rotation do not depend on the place, apart from shrinking
    const probe = dress(scene, { slot: i, phi: 0, s: (sTop + sBottom) / 2, row: i, col: 0 }, false)
    const grow = input.shrink ? scene.dFull / probe.d : 1
    const lo = sTop + (probe.cellH * grow) / 2
    const hi = sBottom - (probe.cellH * grow) / 2
    if (lo > hi) tooTall = true

    let bestPhi = 0
    let bestS = 0
    let bestScore = -Infinity
    let found = false
    const candidate: PatternCopy = { ...probe }

    /**
     * Keep the place if it is free and further from its neighbours than the best so far.
     * `across` runs from 0 to 1 over the part of the turn the shape may be in at that height.
     */
    const consider = (across: number, s: number): void => {
      const d = diameterAt(profile, clamp(s, 0, L))
      const scale = input.shrink ? (d / scene.dFull) * grow : 1
      let phi = -Math.PI + 2 * Math.PI * across
      if (!scene.full) {
        const limit = arcLimit(scene, s, probe.cellW * scale, probe.cellH * scale)
        phi = limit > 0 ? (2 * across - 1) * limit : 0
      }
      candidate.phi = phi
      candidate.s = s
      candidate.d = d
      candidate.width = probe.width * scale
      candidate.height = probe.height * scale
      const r = Math.hypot(candidate.width, candidate.height) / 2
      // never on a keep-out zone, nor closer to one than to another shape
      for (const block of scene.blocks) if (separation(candidate, block, minGap) < minGap - TOLERANCE) return
      let score = reach
      const test = (j: number): boolean => {
        const other = placed[j]
        const dx = (wrapAngle(other.phi - phi) * (other.d + d)) / 4
        const loose = Math.hypot(dx, other.s - s) - r - radii[j]
        if (loose < minGap && separation(candidate, other, minGap) < minGap) return false
        if (loose < score) score = loose
        return true
      }
      if (placed.length <= ALL) {
        score = Infinity
        for (let j = 0; j < placed.length; j++) if (!test(j)) return
      } else {
        const [bs, bp] = boxOf(phi, s)
        for (let a = Math.max(0, bs - 1); a <= Math.min(nS - 1, bs + 1); a++) {
          // around the tumbler the boxes join up; with fewer than three, each is visited once
          for (let k = nPhi < 3 ? 0 : -1; k <= (nPhi < 3 ? nPhi - 1 : 1); k++) {
            const b = nPhi < 3 ? k : (bp + k + nPhi) % nPhi
            const list = boxes.get(a * nPhi + b)
            if (list) for (const j of list) if (!test(j)) return
          }
        }
      }
      if (score > bestScore) {
        bestScore = score
        bestPhi = phi
        bestS = s
        found = true
      }
    }

    for (let c = 0; c < ROUND * ROUNDS; c++) {
      const id = i * (ROUND * ROUNDS) + c
      // even density on the surface: wider parts of the tumbler get more shapes
      let s = (lo + hi) / 2
      if (lo <= hi) {
        for (let attempt = 0; attempt < 4; attempt++) {
          s = lo + hash01(seed, id, CH.candidate + 2 * attempt) * (hi - lo)
          if (hash01(seed, id, CH.candidate + 2 * attempt + 1) * dMax <= diameterAt(profile, clamp(s, 0, L))) break
        }
      }
      consider(hash01(seed, id, CH.candidate + 9), s)
      // the first shape has no neighbours to keep away from: any free place will do
      if (placed.length === 0 && found) break
      if (c % ROUND === ROUND - 1 && found) break
    }

    if (!found && lo <= hi) {
      // Search the band on a grid, across about as finely as along, in a scrambled order:
      // the first free place found is then as good as any other.
      const along = Math.max(2, Math.round(Math.sqrt((SEARCH * (hi - lo)) / ((scene.arc * dMax) / 2))))
      const around = Math.max(4, Math.round(SEARCH / along))
      const places = along * around
      const step = stride(places)
      const start = Math.floor(hash01(seed, i, CH.candidate + 10) * places)
      const turnBy = hash01(seed, i, CH.candidate + 11)
      for (let k = 0; k < places && !found; k++) {
        const at = (start + k * step) % places
        consider(((at % around) + turnBy) / around, lo + ((Math.floor(at / around) + 0.5) / along) * (hi - lo))
      }
    }

    if (found) {
      const copy = dress(scene, { slot: i, phi: bestPhi, s: bestS, row: i, col: 0 }, false)
      const [bs, bp] = boxOf(copy.phi, copy.s)
      const key = bs * nPhi + bp
      const list = boxes.get(key)
      if (list) list.push(placed.length)
      else boxes.set(key, [placed.length])
      placed.push(copy)
      radii.push(radius(copy))
      failures = 0
    } else {
      unplaced++
      failures++
    }
  }
  return { copies: placed, requested: count, unplaced, tooTall }
}

/**
 * `blocks` are the tumbler's keep-out zones as rectangles on the surface (see zoneBlocks):
 * no copy lies on one.
 */
export function generatePattern(profile: ProfileModel, sTop: number, sBottom: number, input: PatternInput, blocks: PatternCopy[] = []): PatternResult {
  if (!(input.size > 0)) throw new Error('The shape size must be greater than zero.')
  const L = profile.length
  const range = diameterRange(profile, clamp(sTop, 0, L), clamp(sBottom, 0, L))
  const covered = patternArc(input)
  const scene: Scene = {
    profile,
    input,
    shapes: input.shapes.length > 0 ? input.shapes : [{ aspect: 1, scale: 1 }],
    sTop,
    sBottom,
    dFull: range.max,
    dMin: range.min,
    arc: covered.angle,
    full: covered.full,
    gap: Math.max(0, Number.isFinite(input.minGap) ? input.minGap : 0),
    blocks,
    blockGap: 0,
    tooWide: false
  }
  scene.blockGap = input.keepApart || input.layout === 'scatter' ? scene.gap : 0

  if (input.layout === 'scatter') {
    const r = scatter(scene)
    return {
      copies: r.copies,
      requested: r.requested,
      unplaced: r.unplaced,
      gaps: null,
      tooTall: r.tooTall,
      tooWide: scene.tooWide,
      limited: null,
      heldBack: 0,
      blocked: 0
    }
  }

  const made = input.layout === 'spiral' ? spiralPlaces(scene) : gridSlots(scene)
  const settled = settle(scene, made.slots)
  return {
    copies: settled.copies,
    requested: made.slots.length,
    unplaced: settled.unplaced,
    gaps: made.gaps,
    tooTall: made.tooTall,
    tooWide: scene.tooWide,
    limited: made.limited,
    heldBack: settled.heldBack,
    blocked: settled.blocked
  }
}
