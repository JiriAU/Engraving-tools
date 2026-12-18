/**
 * Bases and stands for signs, worked out from a few numbers: a flat base
 * with a slot, a pair of feet, an easel, and the tongue a sign needs to fit a
 * bought base.
 *
 * Slots are drawn narrower than what goes into them by the kerf, because the
 * laser widens a slot by that much; the fit is then set by `fit` alone.
 *
 * Side views are worked out with x from the front of the stand to its back
 * and y upward from the table. Outlines to cut are handed over with y
 * downward, as SVG has it.
 */

import type { Pt } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, circle, grow, regionBounds, regionToSubpaths, subtract, unite } from '../shape/region'
import { cutStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type StandStyle = 'base' | 'feet' | 'easel' | 'tongue'

export interface StandOptions {
  style: StandStyle
  /** the sign: its size, and the thickness of what it is made of */
  sign: { width: number; height: number; thickness: number }
  /** how far the sign leans back from upright, in degrees. Feet and easel. */
  lean: number
  /** what the stand is cut from */
  material: { thickness: number; kerf: number }
  /** play in every slot: 0 is snug, more is looser, less than 0 tighter */
  fit: number
  base: {
    /** base beyond each end of the slot */
    margin: number
    /** front to back */
    depth: number
    radius: number
    /** the sign has a tongue that goes into the slot; otherwise the whole sign stands in it */
    tongue: boolean
    tongueLength: number
    /** bases glued on top of each other, for a deeper slot */
    layers: number
  }
  feet: {
    /** front to back */
    depth: number
    height: number
    /** how deep the sign sits in a foot, along the slot */
    slotDepth: number
  }
  easel: {
    /** front to back */
    depth: number
    /** the top of the back rest above the table */
    restHeight: number
    /** between the two sides */
    spacing: number
  }
  /** a base that was bought, such as a lit one for acrylic */
  bought: {
    slotLength: number
    slotWidth: number
    /** how far the sign goes down into it */
    slotDepth: number
    /** play between the tongue and the ends of the slot, in all */
    clearance: number
    /** radius of the sign's top corners */
    radius: number
  }
}

export interface StandPart {
  name: string
  /** how many to cut */
  count: number
  /** cut from the stand's material, or the sign itself */
  of: 'stand' | 'sign'
  /** the lines to cut, y downward, its box starting at 0,0 */
  outline: Region
  width: number
  height: number
}

/** The stand seen from the side with the sign in it: x from front to back, y downward, the table at y = 0. */
export interface SideView {
  stand: Region
  sign: Region
  /** the middle of the sign, where its weight acts */
  balance: Pt
  /** the stand rests on the table from x = 0 to here */
  depth: number
}

export interface Stand {
  parts: StandPart[]
  /** the width the slot for the sign is drawn at. Null where no slot is made. */
  slot: number | null
  side: SideView | null
  /** how far the whole thing can be tilted before it falls over, forward and back, in degrees */
  tip: { forward: number; back: number } | null
  warnings: string[]
}

/** Extra length a slot gets beyond what goes into it, so that it goes in without force along its length. */
const EASE = 0.3
/** Below this many degrees of tilt before falling, a stand is called unsteady. */
export const STEADY_DEGREES = 15
/** The least material to leave beside a slot. */
const LEAST = 6

// The fixed sizes of the easel.
const RISE = 8 // the shelf above the table
const LIP = 6 // the lip in front of the shelf, above it
const LIP_T = 5 // its thickness
const REST_W = 12 // the back rest, front to back
const HEEL = 6 // the blunt end at the back
const BAR_H = 18 // the bar that joins the sides
const OVERHANG = 10 // the bar beyond each side
const TOE_TILT = 20 // the tilt forward an easel is made to stand, in degrees

const rad = (deg: number): number => (deg * Math.PI) / 180
const deg = (r: number): number => (r * 180) / Math.PI
const box = (x: number, y: number, w: number, h: number): Ring => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

/** A rectangle with rounded corners. */
function rounded(x: number, y: number, w: number, h: number, radius: number): Region {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  return r > 0 ? grow([box(x + r, y + r, w - 2 * r, h - 2 * r)], r) : [box(x, y, w, h)]
}

/** A drawing made with y upward, turned to y downward, its box moved to start at 0,0. */
function settle(region: Region): { outline: Region; width: number; height: number } {
  const b = regionBounds(region) ?? { x: 0, y: 0, width: 0, height: 0 }
  const outline = unite(region.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y }))))
  return { outline, width: b.width, height: b.height }
}

/** A side view made with y upward, turned to y downward with the table staying at y = 0. */
const down = (region: Region): Region => unite(region.map((ring) => ring.map((p) => ({ x: p.x, y: -p.y }))))

/** A slab of this thickness standing on `from`, leaning back by `lean`, seen from the side. `from` is the back corner of its foot. */
function leaning(from: Pt, length: number, thickness: number, lean: number): { ring: Ring; middle: Pt } {
  const d = { x: Math.sin(lean), y: Math.cos(lean) }
  const n = { x: -Math.cos(lean), y: Math.sin(lean) }
  const at = (a: number, b: number): Pt => ({ x: from.x + d.x * a + n.x * b, y: from.y + d.y * a + n.y * b })
  return { ring: [at(0, 0), at(length, 0), at(length, thickness), at(0, thickness)], middle: at(length / 2, thickness / 2) }
}

function steadiness(balance: Pt, depth: number): { forward: number; back: number } {
  const lift = Math.max(balance.y, 1e-6)
  return { forward: deg(Math.atan2(balance.x, lift)), back: deg(Math.atan2(depth - balance.x, lift)) }
}

function steadyWarnings(tip: { forward: number; back: number }, deeper: string): string[] {
  if (tip.forward <= 0) return [`The weight of the sign is in front of the stand: it falls forward. ${deeper}`]
  if (tip.back <= 0) return [`The weight of the sign is behind the stand: it falls over backward. ${deeper}`]
  const least = Math.min(tip.forward, tip.back)
  if (least >= STEADY_DEGREES) return []
  return [`A tilt of ${least.toFixed(0)}° ${tip.forward < tip.back ? 'forward' : 'backward'} is enough to make it fall. ${deeper}`]
}

function check(o: StandOptions): void {
  const positive: [number, string][] = [
    [o.sign.width, 'The sign needs a width.'],
    [o.sign.height, 'The sign needs a height.'],
    [o.sign.thickness, 'The sign needs a thickness.']
  ]
  if (o.style !== 'tongue') positive.push([o.material.thickness, 'The material of the stand needs a thickness.'])
  for (const [value, message] of positive) if (!(value > 0)) throw new Error(message)
  if (!(o.material.kerf >= 0) || o.material.kerf > 2) throw new Error('The kerf has to be between 0 and 2 mm.')
}

/** The sign as a blank to cut: a rectangle with a tongue below it, its top corners rounded. Y downward. */
function signWithTongue(width: number, height: number, tongue: number, depth: number, radius: number): Region {
  // only the top corners are rounded: the bottom ones stand on the base
  const body = unite(rounded(0, 0, width, height, radius), [box(0, height / 2, width, height / 2)])
  return tongue > 0 && depth > 0 ? unite(body, [box((width - tongue) / 2, height - 0.01, tongue, depth + 0.01)]) : body
}

function flatBase(o: StandOptions): Stand {
  const { sign, material, base } = o
  const layers = Math.max(1, Math.min(4, Math.round(base.layers)))
  const into = base.tongue ? base.tongueLength : sign.width
  if (base.tongue && !(base.tongueLength > 0 && base.tongueLength < sign.width)) throw new Error('The tongue has to be shorter than the sign is wide.')
  if (base.margin < LEAST) throw new Error(`Leave at least ${LEAST} mm of base beyond each end of the slot.`)
  const slot = sign.thickness - material.kerf + o.fit
  if (!(slot > 0)) throw new Error('The kerf is wider than the sign is thick: no slot is left to draw.')
  if (base.depth < sign.thickness + 2 * LEAST) throw new Error(`The base has to be at least ${Math.ceil(sign.thickness + 2 * LEAST)} mm deep to keep material beside the slot.`)
  const length = into + 2 * base.margin
  const slotLength = into - material.kerf + EASE
  const plate = subtract(rounded(0, 0, length, base.depth, base.radius), [box((length - slotLength) / 2, (base.depth - slot) / 2, slotLength, slot)])
  const parts: StandPart[] = [{ name: 'Base', count: layers, of: 'stand', outline: plate, width: length, height: base.depth }]
  const thick = layers * material.thickness
  if (base.tongue) {
    // the tongue is drawn wider by the kerf so that it comes out at its length, and reaches the table
    const blank = signWithTongue(sign.width, sign.height, base.tongueLength + material.kerf, thick, 0)
    parts.push({ name: 'Sign with its tongue', count: 1, of: 'sign', outline: blank, width: sign.width, height: sign.height + thick })
  }
  // from the side: the base lying flat, and the sign upright through the middle of it
  const foot = base.tongue ? thick : 0
  const x = base.depth / 2 - sign.thickness / 2
  const side: SideView = {
    stand: down([box(0, 0, base.depth, thick)]),
    sign: down([box(x, 0, sign.thickness, foot + sign.height)]),
    balance: { x: base.depth / 2, y: -(foot + sign.height / 2) },
    depth: base.depth
  }
  const tip = steadiness({ x: side.balance.x, y: -side.balance.y }, base.depth)
  const warnings = steadyWarnings(tip, 'Make the base deeper.')
  if (thick < 5) warnings.push(`The slot is only ${+thick.toFixed(1)} mm deep. Glue two or three bases on top of each other, or use thicker material, for a sign that stands firmly.`)
  return { parts, slot, side, tip, warnings }
}

function feet(o: StandOptions): Stand {
  const { sign, material } = o
  const f = o.feet
  if (o.lean < 0 || o.lean > 30) throw new Error('The lean has to be between 0 and 30 degrees.')
  const lean = rad(o.lean)
  const slot = sign.thickness - material.kerf + o.fit
  if (!(slot > 0)) throw new Error('The kerf is wider than the sign is thick: no slot is left to draw.')
  if (!(f.slotDepth > 0)) throw new Error('The slot needs a depth.')
  // the bottom of the slot, in the middle of its width
  const y0 = f.height - f.slotDepth * Math.cos(lean)
  if (y0 < LEAST) throw new Error(`The slot is too deep for the foot. Leave at least ${LEAST} mm of foot under it.`)
  // the sign is put where its weight comes down in the middle of the foot, as far as the foot allows
  const across = slot / Math.cos(lean) / 2
  const least = LEAST + across
  const most = f.depth - LEAST - across - f.slotDepth * Math.sin(lean)
  if (most < least) throw new Error('The foot is too short for a slot that leans this much. Make the foot deeper.')
  const x0 = Math.max(least, Math.min(most, f.depth / 2 - (sign.height / 2) * Math.sin(lean)))
  const d = { x: Math.sin(lean), y: Math.cos(lean) }
  const n = { x: Math.cos(lean), y: -Math.sin(lean) }
  const reach = f.slotDepth + 10
  const cutOut: Ring = [
    { x: x0 - (n.x * slot) / 2, y: y0 - (n.y * slot) / 2 },
    { x: x0 + (n.x * slot) / 2, y: y0 + (n.y * slot) / 2 },
    { x: x0 + (n.x * slot) / 2 + d.x * reach, y: y0 + (n.y * slot) / 2 + d.y * reach },
    { x: x0 - (n.x * slot) / 2 + d.x * reach, y: y0 - (n.y * slot) / 2 + d.y * reach }
  ]
  // a flat bottom and a rounded top
  const r = Math.min(f.height * 0.6, f.depth / 4)
  const body = unite(rounded(0, 0, f.depth, f.height, r), [box(0, 0, f.depth, f.height / 2)])
  const profile = subtract(body, unite([cutOut]))
  const foot = settle(profile)
  // the sign stands in the slot: its back face along the back of the slot
  const slab = leaning({ x: x0 + (n.x * sign.thickness) / 2, y: y0 + (n.y * sign.thickness) / 2 }, sign.height, sign.thickness, lean)
  const side: SideView = { stand: down(profile), sign: down([slab.ring]), balance: { x: slab.middle.x, y: -slab.middle.y }, depth: f.depth }
  const tip = steadiness(slab.middle, f.depth)
  const warnings = steadyWarnings(tip, 'Make the feet deeper, or lean the sign less.')
  if (f.slotDepth < 2 * sign.thickness) warnings.push('The slot is shallow for this thickness: the sign can rock in it. Twice the thickness of the sign or more holds it.')
  return { parts: [{ name: 'Foot', count: 2, of: 'stand', ...foot }], slot, side, tip, warnings }
}

function easel(o: StandOptions): Stand {
  const { sign, material } = o
  const e = o.easel
  if (o.lean < 5 || o.lean > 35) throw new Error('On an easel the sign has to lean back between 5 and 35 degrees.')
  const lean = rad(o.lean)
  const joint = material.thickness - material.kerf + o.fit
  if (!(joint > 0)) throw new Error('The kerf is wider than the material is thick: no slot is left to draw.')
  if (e.restHeight < RISE + 20) throw new Error(`The back rest has to be at least ${RISE + 20} mm high.`)
  // The sign stands near the front, so a toe reaches forward of it: far enough that it takes a
  // tilt of TOE_TILT degrees to tip the sign over the front edge.
  const reach = LIP_T + 1.5 + sign.thickness - (sign.thickness / 2) * Math.cos(lean) + (sign.height / 2) * Math.sin(lean)
  const height = RISE + (sign.height / 2) * Math.cos(lean) + (sign.thickness / 2) * Math.sin(lean)
  const wanted = Math.ceil(height * Math.tan(rad(TOE_TILT)) - reach)
  const toe = wanted >= 3 ? wanted : 0
  // the shelf holds the foot of the sign; the back rest starts where it ends
  const shelf = sign.thickness + 1.5
  const lipX = toe + LIP_T
  const restX = lipX + shelf
  const topX = restX + (e.restHeight - RISE) * Math.tan(lean)
  const least = topX + REST_W + 14 + joint
  if (e.depth < least) throw new Error(`The easel has to be at least ${Math.ceil(least)} mm deep for a sign and a back rest this high, at this lean.`)
  const profile: Ring = [
    { x: 0, y: 0 },
    { x: e.depth, y: 0 },
    { x: e.depth, y: HEEL },
    { x: topX + REST_W, y: e.restHeight },
    { x: topX, y: e.restHeight },
    { x: restX, y: RISE },
    { x: lipX, y: RISE },
    { x: lipX, y: RISE + LIP },
    { x: toe, y: RISE + LIP },
    ...(toe > 0
      ? [
          { x: toe, y: RISE },
          { x: 0, y: RISE }
        ]
      : [])
  ]
  // The bar that joins the sides stands on the table behind the back rest, where the side is just higher than it.
  // Bar and side are each slotted half way, from below and from above.
  const slope = (e.restHeight - HEEL) / (e.depth - topX - REST_W)
  const barX = Math.min(e.depth - 10 - joint / 2, Math.max(topX + REST_W + joint / 2 + 2, e.depth - (BAR_H + 5 - HEEL) / slope))
  const sideCut = subtract(grow(grow([profile], -1.5), 1.5), [box(barX - joint / 2, BAR_H / 2, joint, e.restHeight)])
  if (!(e.spacing >= 20)) throw new Error('The sides have to stand at least 20 mm apart.')
  const barLength = e.spacing + 2 * OVERHANG
  const bar = subtract([box(0, 0, barLength, BAR_H)], [box(OVERHANG - joint / 2, -1, joint, BAR_H / 2 + 1), box(barLength - OVERHANG - joint / 2, -1, joint, BAR_H / 2 + 1)])
  // the sign stands on the shelf and leans against the front of the back rest
  const slab = leaning({ x: restX, y: RISE }, sign.height, sign.thickness, lean)
  const side: SideView = { stand: down(sideCut), sign: down([slab.ring]), balance: { x: slab.middle.x, y: -slab.middle.y }, depth: e.depth }
  const tip = steadiness(slab.middle, e.depth)
  const warnings = steadyWarnings(tip, 'Make the easel deeper.')
  if (e.restHeight - RISE < sign.height * Math.cos(lean) * 0.3) warnings.push('The back rest reaches less than a third of the way up the sign. A higher one holds it better.')
  if (e.spacing > sign.width - 10) warnings.push('The sides stand wider apart than the sign is wide.')
  return {
    parts: [
      { name: 'Side', count: 2, of: 'stand', ...settle(sideCut) },
      { name: 'Bar', count: 1, of: 'stand', ...settle(bar) }
    ],
    slot: joint,
    side,
    tip,
    warnings
  }
}

function tongueFor(o: StandOptions): Stand {
  const { sign, material } = o
  const b = o.bought
  if (!(b.slotLength > 0 && b.slotWidth > 0 && b.slotDepth > 0)) throw new Error('The slot of the base needs a length, a width and a depth.')
  const warnings: string[] = []
  if (sign.thickness > b.slotWidth) warnings.push(`The sign is ${+sign.thickness.toFixed(2)} mm thick and the slot ${+b.slotWidth.toFixed(2)} mm wide: it will not go in.`)
  else if (b.slotWidth - sign.thickness > 0.5) warnings.push(`The slot is ${+(b.slotWidth - sign.thickness).toFixed(2)} mm wider than the sign is thick: the sign will stand loosely.`)
  const length = b.slotLength - Math.max(0, b.clearance)
  if (!(length > 0)) throw new Error('The clearance takes up the whole slot.')
  if (sign.width <= length) {
    warnings.push('The sign is no wider than the slot, so it needs no tongue: its whole foot goes in. The blank is drawn that much taller.')
    const blank = signWithTongue(sign.width, sign.height + b.slotDepth, 0, 0, b.radius)
    return { parts: [{ name: 'Sign', count: 1, of: 'sign', outline: blank, width: sign.width, height: sign.height + b.slotDepth }], slot: null, side: null, tip: null, warnings }
  }
  // drawn wider by the kerf, so that the tongue comes out at its length
  const blank = signWithTongue(sign.width, sign.height, length + material.kerf, b.slotDepth, b.radius)
  return { parts: [{ name: 'Sign with its tongue', count: 1, of: 'sign', outline: blank, width: sign.width, height: sign.height + b.slotDepth }], slot: null, side: null, tip: null, warnings }
}

/** Throws, in words for the user, when the numbers cannot make a stand. */
export function makeStand(o: StandOptions): Stand {
  check(o)
  return o.style === 'base' ? flatBase(o) : o.style === 'feet' ? feet(o) : o.style === 'easel' ? easel(o) : tongueFor(o)
}

export interface StandSheet {
  /** which material it is cut from */
  of: 'stand' | 'sign'
  group: FlatGroup
  page: Rect
}

/** Room between parts, and around them, on a saved sheet. */
export const PART_GAP = 4

/** The files to save: the parts of the stand side by side, every copy drawn, and the sign on a sheet of its own. */
export function standSheets(stand: Stand): StandSheet[] {
  const sheets: StandSheet[] = []
  for (const of of ['stand', 'sign'] as const) {
    const parts = stand.parts.filter((p) => p.of === of)
    if (parts.length === 0) continue
    const children: FlatNode[] = []
    let x = PART_GAP
    let tallest = 0
    for (const part of parts) {
      for (let i = 0; i < part.count; i++) {
        const moved = part.outline.map((ring) => ring.map((p) => ({ x: p.x + x, y: p.y + PART_GAP })))
        children.push({ type: 'path', subpaths: regionToCurves(moved), style: cutStyle() })
        x += part.width + PART_GAP
        tallest = Math.max(tallest, part.height)
      }
    }
    sheets.push({ of, group: { type: 'group', children: [{ type: 'group', id: 'cut', label: 'Cut', children }] }, page: { x: 0, y: 0, width: x, height: tallest + 2 * PART_GAP } })
  }
  return sheets
}

export const STAND_COLORS = { stand: '#c79a5b', sign: '#5b8def', table: '#6b7280', balance: '#e5484d' }

/** The stand from the side with the sign in it, the table, and a plumb line from the middle of the sign. For the preview only. */
export function sideViewDrawing(side: SideView): { group: FlatGroup; bounds: Rect } {
  const fill = (region: Region, color: string, opacity = 1): FlatNode => ({
    type: 'path',
    subpaths: regionToSubpaths(region),
    style: { fill: color, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity, extra: {} }
  })
  const b = regionBounds(unite(side.stand, side.sign)) ?? { x: 0, y: 0, width: 1, height: 1 }
  const pad = Math.max(b.width, b.height) * 0.08
  const left = Math.min(b.x, 0) - pad
  const right = Math.max(b.x + b.width, side.depth) + pad
  const line = Math.max(b.width, b.height) / 220
  const children: FlatNode[] = [
    fill([box(left, 0, right - left, line * 1.5)], STAND_COLORS.table),
    fill(side.stand, STAND_COLORS.stand),
    fill(side.sign, STAND_COLORS.sign, 0.85),
    // the plumb line: where it meets the table shows how much room the weight has to each side
    fill([box(side.balance.x - line / 2, side.balance.y, line, -side.balance.y)], STAND_COLORS.balance),
    fill([circle(side.balance.x, side.balance.y, line * 3)], STAND_COLORS.balance)
  ]
  return { group: { type: 'group', children }, bounds: { x: left, y: b.y - pad, width: right - left, height: -b.y + 2 * pad } }
}
