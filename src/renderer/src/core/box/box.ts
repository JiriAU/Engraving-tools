/**
 * Boxes, drawers and lanterns of finger-jointed panels (see joints.ts), with
 * the parts that go with each: a lid, the rails a sliding lid runs in, the
 * drawers of a carcass, the holder for a tea light.
 *
 * Sizes are in millimetres, x along the length, y across from the front and z
 * up. Parts are worked out flat, as they come out of the material; the files
 * grow them by half the kerf, as the crate maker does (boxPieces).
 */

import { SHEET_PATTERN_DEFAULTS, makeSheetPattern } from '../patterns'
import type { Piece } from '../crate/sheets'
import { type Region, type Ring, circle, grow, overlap, piecesOf, regionArea, regionBounds, regionOfArtwork, strokeRegion, subtract } from '../shape/region'
import { type Face, type JointedPanel, type Vec3, jointedBox } from './joints'

export type BoxKind = 'box' | 'drawers' | 'lantern'
export type LidKind = 'none' | 'lift' | 'slide'
export type LanternPattern = 'honeycomb' | 'cells' | 'scales' | 'dots'

export interface BoxOptions {
  kind: BoxKind
  /** the size as measured, inside or outside: for drawers, of the carcass */
  length: number
  width: number
  height: number
  measure: 'inside' | 'outside'
  material: { thickness: number; kerf: number }
  /** play in every joint: 0 is snug, more is looser, less than 0 tighter */
  fit: number
  /** about how wide a finger is made */
  finger: number
  lid: LidKind
  /** room for a sliding lid in its rails, and for a drawer in its carcass, on every side */
  play: number
  drawers: number
  /** the finger hole in a sliding lid and in each drawer front: its width and height */
  pull: { width: number; height: number }
  lantern: {
    pattern: LanternPattern
    /** the size of one cell of the pattern */
    size: number
    /** how wide the bars of material between the holes are */
    bar: number
    /** the solid frame left round the pattern on each wall */
    border: number
    top: 'open' | 'vent'
    /** the hole the tea light sits in */
    light: number
  }
}

/** A part as it comes out of the material, and where each copy goes. */
export interface BoxPart {
  name: string
  face: Region
  width: number
  height: number
  places: Place[]
}

export interface Place {
  origin: Vec3
  u: Vec3
  v: Vec3
  w: Vec3
  /** which way it is pulled out to show how the box goes together */
  out: Vec3
  /** how far, as a share of the pull: drawers come out further than their own panels */
  pull?: number
  /** drawers slide out to the front as a whole */
  group?: number
}

export interface Size3 {
  length: number
  width: number
  height: number
}

export interface MadeBox {
  kind: BoxKind
  outside: Size3
  /** the room inside: in a box under its lid, in a carcass for the drawers, in a drawer for one drawer */
  inside: Size3
  /** a drawer's outside, for drawers */
  drawer: Size3 | null
  thickness: number
  parts: BoxPart[]
  fingers: { least: number; most: number }
  warnings: string[]
  notes: string[]
}

/** The least material to leave beside a hole or the edge. */
const LEAST = 6
/** Room round a lid's insert inside the walls, on every side. */
const INSERT_PLAY = 0.5
/** The rails under a sliding lid: how high they are, at most. */
const RAIL = 10
/** Bars of material thinner than this break when the part is handled. */
const THIN_BAR = 2.5
/** A tea light's flame needs this much room above the cup before the top; the cup stands this high. */
const FLAME_ROOM = 60
const TEA_LIGHT = 16

const box = (x: number, y: number, w: number, h: number): Ring => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

const mm = (v: number): string => String(+v.toFixed(1))

/** A hole with round ends, for a finger to pull by. */
function stadium(cx: number, cy: number, w: number, h: number): Region {
  const r = Math.min(w, h) / 2
  if (w - 2 * r < 1e-6) return [circle(cx, cy, r)]
  return strokeRegion([{ x: cx - w / 2 + r, y: cy }, { x: cx + w / 2 - r, y: cy }], false, 2 * r, true)
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]

function placeOf(p: JointedPanel, shift: Vec3 = [0, 0, 0], extra: Partial<Place> = {}): Place {
  return { origin: add(p.origin, shift), u: p.u, v: p.v, w: p.w, out: p.out, ...extra }
}

const NAMES: Record<Face, string> = { front: 'Front', back: 'Back', left: 'Left side', right: 'Right side', bottom: 'Bottom', top: 'Top' }

/**
 * Panels that are the same shape go together as one part with several places,
 * so that a box lists "2 × side" and not a left and a right.
 */
function partsOf(panels: JointedPanel[], names: Partial<Record<Face, string>>, shift: Vec3 = [0, 0, 0], extra: Partial<Place> = {}): BoxPart[] {
  const parts: BoxPart[] = []
  const key = (r: Region): string => JSON.stringify(r.map((ring) => ring.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)])))
  const keys: string[] = []
  for (const p of panels) {
    const k = key(p.region)
    const i = keys.indexOf(k)
    if (i >= 0) {
      parts[i].places.push(placeOf(p, shift, extra))
      continue
    }
    keys.push(k)
    parts.push({ name: names[p.face] ?? NAMES[p.face], face: p.region, width: p.width, height: p.height, places: [placeOf(p, shift, extra)] })
  }
  // the same shape under two names (a front and a back) takes the shorter name
  return parts.map((part) => (part.places.length === 2 && part.name === NAMES.front ? { ...part, name: 'Front and back' } : part.places.length === 2 && part.name === NAMES.left ? { ...part, name: 'Side' } : part))
}

function check(o: BoxOptions): void {
  const positive: [number, string][] = [
    [o.length, 'The box needs a length.'],
    [o.width, 'The box needs a width.'],
    [o.height, 'The box needs a height.'],
    [o.material.thickness, 'The material needs a thickness.']
  ]
  for (const [value, message] of positive) if (!(value > 0)) throw new Error(message)
  if (!(o.material.kerf >= 0) || o.material.kerf > 2) throw new Error('The kerf has to be between 0 and 2 mm.')
  if (!(Math.abs(o.fit) <= 1)) throw new Error('The fit has to be between -1 and 1 mm.')
  if (!(o.finger >= o.material.thickness)) throw new Error(`The fingers have to be at least as wide as the material is thick, ${mm(o.material.thickness)} mm.`)
  if (!(o.play >= 0 && o.play <= 5)) throw new Error('The play has to be between 0 and 5 mm.')
}

/** A flat plate placed level at a height, its corner at x, y. */
function level(x: number, y: number, z: number, out: Vec3 = [0, 0, 1]): Place {
  return { origin: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1], out }
}

/** Throws, in words for the user, when the numbers cannot make the box. */
export function makeBox(o: BoxOptions): MadeBox {
  check(o)
  if (o.kind === 'drawers') return makeDrawers(o)
  if (o.kind === 'lantern') return makeLantern(o)
  return o.lid === 'slide' ? makeSlidingBox(o) : makeLidBox(o)
}

function smallest(t: number): number {
  return 4 * t + 2 * LEAST
}

function sizeCheck(L: number, W: number, H: number, t: number, what: string): void {
  const least = smallest(t)
  if (L < least || W < least || H < least) throw new Error(`The ${what} has to be at least ${mm(least)} mm each way on the outside, for this material.`)
}

/** An open box, with a lid that lifts off or none. */
function makeLidBox(o: BoxOptions): MadeBox {
  const t = o.material.thickness
  const inside = o.measure === 'inside'
  const L = inside ? o.length + 2 * t : o.length
  const W = inside ? o.width + 2 * t : o.width
  // measured inside, the room is under the lid insert, which hangs one thickness into the box
  const H = inside ? o.height + t + (o.lid === 'lift' ? t : 0) : o.height
  sizeCheck(L, W, H, t, 'box')
  const made = jointedBox({ size: [L, W, H], thickness: t, finger: o.finger, faces: ['bottom', 'front', 'back', 'left', 'right'] })
  const parts = partsOf(made.panels, {})
  const notes: string[] = []
  if (o.lid === 'lift') {
    // a plate on top, and a smaller one glued under it that drops inside the walls and keeps it in place
    parts.push({ name: 'Lid', face: [box(0, 0, L, W)], width: L, height: W, places: [level(0, 0, H, [0, 0, 1])] })
    const iw = L - 2 * t - 2 * INSERT_PLAY
    const ih = W - 2 * t - 2 * INSERT_PLAY
    parts.push({ name: 'Lid insert', face: [box(0, 0, iw, ih)], width: iw, height: ih, places: [level(t + INSERT_PLAY, t + INSERT_PLAY, H - t, [0, 0, 1])] })
    notes.push('Glue the lid insert in the middle of the underside of the lid: it drops inside the walls and keeps the lid in place.')
  }
  return {
    kind: 'box',
    outside: { length: L, width: W, height: o.lid === 'lift' ? H + t : H },
    inside: { length: L - 2 * t, width: W - 2 * t, height: H - t - (o.lid === 'lift' ? t : 0) },
    drawer: null,
    thickness: t,
    parts,
    fingers: made.fingers,
    warnings: [],
    notes
  }
}

/**
 * A box with a lid that slides in grooves. A laser cannot cut a groove part way into a wall, so
 * the grooves are made of strips glued inside the left, right and back walls: a rail under the lid,
 * and a lip over it. The front is lowered so the lid slides out over it.
 */
function makeSlidingBox(o: BoxOptions): MadeBox {
  const t = o.material.thickness
  const g = o.play
  const inside = o.measure === 'inside'
  const L = inside ? o.length + 2 * t : o.length
  const W = inside ? o.width + 2 * t : o.width
  // inside is the room under the lid: the base, the lid, the lip over it and the room round the lid
  const H = inside ? o.height + 3 * t + g : o.height
  sizeCheck(L, W, H, t, 'box')
  // the lid lies in the groove between the rail's top and the lip's bottom
  const lipBottom = H - t
  const grooveBottom = lipBottom - t - g
  const front = grooveBottom
  const railHeight = Math.min(RAIL, grooveBottom - t)
  if (railHeight < 3) throw new Error('The box is too low for a sliding lid. Make it higher.')
  const made = jointedBox({ size: [L, W, H], thickness: t, finger: o.finger, faces: ['bottom', 'front', 'back', 'left', 'right'], frontHeight: front })
  const parts = partsOf(made.panels, { front: 'Front (lowered)' })

  // the lid: from the front edge of the box to the back wall, and from wall to wall, less the play
  const lidL = L - 2 * t - g
  const lidW = W - t - g / 2
  const pull = o.pull
  if (!(pull.width > 0 && pull.height > 0)) throw new Error('The finger hole needs a width and a height.')
  if (pull.width > lidL - 2 * (2 * t + LEAST)) throw new Error('The finger hole is wider than the lid leaves room for.')
  if (pull.height + 2 * LEAST > lidW / 2) throw new Error('The finger hole is too high for the lid.')
  const lidFace = subtract([box(0, 0, lidL, lidW)], stadium(lidL / 2, LEAST + t + pull.height / 2, pull.width, pull.height))
  parts.push({ name: 'Sliding lid', face: lidFace, width: lidL, height: lidW, places: [{ ...level(t + g / 2, 0, grooveBottom + g / 2), out: [0, -1, 0], pull: 2.5 }] })

  // rails under the lid and lips over it, glued inside the walls; the sides' run from the front to the back's
  const sideLen = W - 2 * t
  const backLen = L - 4 * t
  const lipSideLen = W - t - t
  const strip = (len: number, h: number): Region => [box(0, 0, len, h)]
  const x0 = t
  const x1 = L - 2 * t
  parts.push({
    name: 'Side rail',
    face: strip(sideLen, railHeight),
    width: sideLen,
    height: railHeight,
    places: [
      { origin: [x0, t, grooveBottom - railHeight], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0], out: [1, 0, 0] },
      { origin: [x1, t, grooveBottom - railHeight], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0], out: [-1, 0, 0] }
    ]
  })
  parts.push({
    name: 'Back rail',
    face: strip(backLen, railHeight),
    width: backLen,
    height: railHeight,
    places: [{ origin: [2 * t, W - 2 * t, grooveBottom - railHeight], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0], out: [0, -1, 0] }]
  })
  // the lips reach to the front edge, over the lowered front
  parts.push({
    name: 'Side lip',
    face: strip(lipSideLen + t, t),
    width: lipSideLen + t,
    height: t,
    places: [
      { origin: [x0, 0, lipBottom], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0], out: [1, 0, 0] },
      { origin: [x1, 0, lipBottom], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0], out: [-1, 0, 0] }
    ]
  })
  parts.push({
    name: 'Back lip',
    face: strip(backLen, t),
    width: backLen,
    height: t,
    places: [{ origin: [2 * t, W - 2 * t, lipBottom], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0], out: [0, -1, 0] }]
  })

  const warnings: string[] = []
  if (t < 2.5) warnings.push(`The lips over the lid are only ${mm(t)} mm high, as thick as the material: handle them gently until the glue has set.`)
  return {
    kind: 'box',
    outside: { length: L, width: W, height: H },
    inside: { length: L - 2 * t, width: W - 2 * t, height: grooveBottom - t },
    drawer: null,
    thickness: t,
    parts,
    fingers: made.fingers,
    warnings,
    notes: [
      `Glue the rails inside the left, right and back walls with their tops ${mm(grooveBottom - t)} mm above the bottom (level with the top of the front), and the lips along the top edge. The lid slides in between, over the front.`
    ]
  }
}

/** A carcass open at the front, and drawers that slide into it one above the other. */
function makeDrawers(o: BoxOptions): MadeBox {
  const t = o.material.thickness
  const p = o.play
  const n = Math.round(o.drawers)
  if (!(n >= 1 && n <= 8)) throw new Error('A carcass takes from 1 to 8 drawers.')
  const inside = o.measure === 'inside'
  const L = inside ? o.length + 2 * t : o.length
  const W = inside ? o.width + t : o.width
  const H = inside ? o.height + 2 * t : o.height
  sizeCheck(L, W, H, t, 'carcass')
  const carcass = jointedBox({ size: [L, W, H], thickness: t, finger: o.finger, faces: ['bottom', 'top', 'back', 'left', 'right'] })
  const parts = partsOf(carcass.panels, { bottom: 'Carcass top and bottom', top: 'Carcass top and bottom', back: 'Carcass back', left: 'Carcass side', right: 'Carcass side' })

  // each drawer: as wide as the carcass inside less the play each side, as deep as it less the play at the back
  const dl = L - 2 * t - 2 * p
  const dw = W - t - p
  const dh = (H - 2 * t - (n + 1) * p) / n
  const least = smallest(t)
  if (dh < Math.max(least, o.pull.height + 2 * LEAST + t)) throw new Error(`${n} drawers come out ${mm(dh)} mm high each, too low. Use fewer drawers or a taller carcass.`)
  if (dl < least || dw < least) throw new Error('The carcass is too small inside for a drawer.')
  if (!(o.pull.width > 0 && o.pull.height > 0)) throw new Error('The finger hole needs a width and a height.')
  if (o.pull.width > dl - 2 * (t + LEAST)) throw new Error('The finger holes are wider than the drawer fronts leave room for.')
  const drawer = jointedBox({ size: [dl, dw, dh], thickness: t, finger: o.finger, faces: ['bottom', 'front', 'back', 'left', 'right'] })
  // the finger hole near the top of the front
  const front = drawer.panels.find((d) => d.face === 'front')!
  front.region = subtract(front.region, stadium(dl / 2, dh - LEAST - o.pull.height / 2, o.pull.width, o.pull.height))
  for (let k = 0; k < n; k++) {
    const shift: Vec3 = [t + p, 0, t + p + k * (dh + p)]
    const drawerParts = partsOf(drawer.panels, { front: 'Drawer front', back: 'Drawer back', left: 'Drawer side', right: 'Drawer side', bottom: 'Drawer bottom' }, shift, { group: k + 1 })
    for (const part of drawerParts) {
      const known = parts.find((q) => q.name === part.name)
      if (known) known.places.push(...part.places)
      else parts.push(part)
    }
  }
  const warnings: string[] = []
  if (p < 0.3) warnings.push(`With ${mm(p)} mm of play a drawer may stick: wood swells, and every joint adds a little. About 1 mm slides well.`)
  return {
    kind: 'drawers',
    outside: { length: L, width: W, height: H },
    inside: { length: L - 2 * t, width: W - t, height: H - 2 * t },
    drawer: { length: dl, width: dw, height: dh },
    thickness: t,
    parts,
    fingers: { least: Math.min(carcass.fingers.least, drawer.fingers.least), most: Math.max(carcass.fingers.most, drawer.fingers.most) },
    warnings,
    notes: ['The drawers stand on each other inside the carcass. Sand the bottom edges of the drawers lightly if they rub.']
  }
}

/** The holes a pattern makes in a rectangle: the spaces between its lines, or its dots. */
function patternHoles(o: BoxOptions['lantern'], x: number, y: number, w: number, h: number): Region {
  const style = { ...SHEET_PATTERN_DEFAULTS[o.pattern], size: o.size, line: o.pattern === 'dots' ? Math.max(1, o.size - o.bar) : o.bar, fade: 0, variety: o.pattern === 'cells' ? 0.6 : 0, whole: false, invert: false }
  const made = makeSheetPattern({ ...style, kind: o.pattern, width: w, height: h, output: 'fill', even: false })
  // y downward in the pattern, upward on the panel
  const ink = regionOfArtwork(made.group).map((ring) => ring.map((p) => ({ x: x + p.x, y: y + h - p.y })))
  const area = [box(x, y, w, h)]
  return o.pattern === 'dots' ? overlap(ink, area) : subtract(area, ink)
}

/** Keep the largest piece of a panel; anything that would fall out when cut is left out. Says how many were. */
function onePiece(region: Region): { region: Region; dropped: number } {
  const pieces = piecesOf(region)
  if (pieces.length <= 1) return { region, dropped: 0 }
  const sorted = [...pieces].sort((a, b) => regionArea(b) - regionArea(a))
  return { region: sorted[0], dropped: sorted.length - 1 }
}

/** A lantern: patterned walls, a top that is open or has a vent, and a holder for a tea light on the bottom. */
function makeLantern(o: BoxOptions): MadeBox {
  const t = o.material.thickness
  const l = o.lantern
  const inside = o.measure === 'inside'
  const withTop = l.top === 'vent'
  const L = inside ? o.length + 2 * t : o.length
  const W = inside ? o.width + 2 * t : o.width
  const H = inside ? o.height + t * (withTop ? 2 : 1) : o.height
  sizeCheck(L, W, H, t, 'lantern')
  if (!(l.size > 0)) throw new Error('The pattern needs a size.')
  if (!(l.bar > 0)) throw new Error('The bars between the holes need a width.')
  if (l.pattern !== 'dots' && l.bar >= l.size) throw new Error('The bars are as wide as the pattern is large: there would be no holes. Make the bars thinner or the pattern larger.')
  if (!(l.border >= LEAST)) throw new Error(`Leave at least ${LEAST} mm of solid frame round the pattern.`)
  const faces: Face[] = ['bottom', 'front', 'back', 'left', 'right']
  if (withTop) faces.push('top')
  const made = jointedBox({ size: [L, W, H], thickness: t, finger: o.finger, faces })
  let dropped = 0
  for (const panel of made.panels) {
    if (panel.face === 'bottom' || panel.face === 'top') continue
    const x = t + l.border
    const y = t + l.border
    const w = panel.width - 2 * (t + l.border)
    const h = panel.height - (withTop ? 2 : 1) * t - 2 * l.border
    if (w < l.size || h < l.size) throw new Error('The walls are too small for the pattern and its frame. Make the lantern larger, the frame narrower or the pattern smaller.')
    const cut = onePiece(subtract(panel.region, patternHoles(l, x, y, w, h)))
    panel.region = cut.region
    dropped += cut.dropped
  }
  const iw = L - 2 * t
  const ih = W - 2 * t
  if (withTop) {
    const top = made.panels.find((p) => p.face === 'top')!
    const r = Math.min(iw, ih) * 0.3
    top.region = subtract(top.region, [circle(L / 2, W / 2, r)])
  }
  const parts = partsOf(made.panels, {})
  // the holder: a plate glued on the bottom, with a hole the tea light sits in
  const hw = iw - 2 * INSERT_PLAY
  const hh = ih - 2 * INSERT_PLAY
  if (l.light + 2 * LEAST > Math.min(hw, hh)) throw new Error(`The lantern is too small inside for a tea light hole of ${mm(l.light)} mm.`)
  parts.push({
    name: 'Tea light holder',
    face: subtract([box(0, 0, hw, hh)], [circle(hw / 2, hh / 2, l.light / 2)]),
    width: hw,
    height: hh,
    places: [level(t + INSERT_PLAY, t + INSERT_PLAY, t, [0, 0, 1])]
  })
  const warnings: string[] = []
  if (l.bar < THIN_BAR) warnings.push(`Bars of ${mm(l.bar)} mm between the holes break easily. ${THIN_BAR} mm or more holds.`)
  if (dropped > 0) warnings.push(`${dropped} small ${dropped === 1 ? 'piece' : 'pieces'} of the pattern would fall out when cut, and ${dropped === 1 ? 'is' : 'are'} left out.`)
  const room = H - 2 * t - (withTop ? t : 0) - TEA_LIGHT
  if (room < FLAME_ROOM) warnings.push(`There is ${mm(room)} mm above the tea light. A flame wants ${FLAME_ROOM} mm or more before the top, or a battery tea light.`)
  return {
    kind: 'lantern',
    outside: { length: L, width: W, height: H },
    inside: { length: iw, width: ih, height: H - t * (withTop ? 2 : 1) },
    drawer: null,
    thickness: t,
    parts,
    fingers: made.fingers,
    warnings,
    notes: ['Glue the tea light holder on the bottom, inside the walls. Wood burns: never leave a lit candle alone in it; a battery tea light is safer.']
  }
}

/** Every part to cut for a number of boxes, grown for the kerf and the fit, as the crate maker's sheets take them. */
export function boxPieces(made: MadeBox, count: number, kerf: number, fit: number): Piece[] {
  const out: Piece[] = []
  for (const part of made.parts) {
    const grown = grow(part.face, kerf / 2 - fit / 4)
    const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
    const outline = grown.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y })))
    const piece = { name: part.name, outline, width: b.width, height: b.height, area: regionArea(part.face) }
    for (let i = 0; i < part.places.length * count; i++) out.push(piece)
  }
  return out
}

/** A part in its place for the 3D view. */
export interface PlacedPart {
  face: Region
  origin: Vec3
  u: Vec3
  v: Vec3
  w: Vec3
}

/** Every part in its place, pulled `apart` from the middle to show how they go together. Drawers slide out to the front instead. */
export function assembleBox(made: MadeBox, apart = 0): PlacedPart[] {
  const out: PlacedPart[] = []
  for (const part of made.parts) {
    for (const place of part.places) {
      let shift: Vec3 = [0, 0, 0]
      if (place.group) {
        // a drawer comes out to the front, the lower ones less far, so all can be seen
        shift = [0, -apart * (0.8 + 0.5 * (place.group - 1)), 0]
      } else {
        shift = [place.out[0] * apart * (place.pull ?? 1), place.out[1] * apart * (place.pull ?? 1), place.out[2] * apart * (place.pull ?? 1)]
      }
      out.push({ face: part.face, origin: add(place.origin, shift), u: place.u, v: place.v, w: place.w })
    }
  }
  return out
}

/** How many parts one box takes. */
export function partCount(made: MadeBox): number {
  return made.parts.reduce((n, p) => n + p.places.length, 0)
}
