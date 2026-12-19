/**
 * Picture frames built from stacked sheets: a front with a window a little
 * smaller than the photo, layers behind it with a rebate a little larger, to
 * take the glass, the photo and a back that fits in the rebate and is held by
 * turn buttons.
 *
 * Sizes are in millimetres. Layers are worked out flat, y upward, with the
 * middle of the photo at 0,0; the files have y downward. The front layer is a
 * file of its own, as it carries the engraving; the other parts are laid out
 * on sheets as the crate maker does.
 */

import { type Subpath, emptyBox, extendBox, mapSubpath } from '../bezier/cubic'
import type { Piece } from '../crate/sheets'
import { regionToCurves } from '../shape/fitCurves'
import { type Region, type Ring, circle, grow, regionArea, regionBounds, subtract } from '../shape/region'
import { cutStyle, engraveStyle, scoreStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'

export type FrameShape = 'rectangle' | 'rounded' | 'oval'
export type FrameLines = 'none' | 'one' | 'two'

export interface FrameOptions {
  photo: { width: number; height: number }
  shape: FrameShape
  /** the frame's width round the window */
  border: number
  /** the window's corner radius, for a rounded frame */
  corner: number
  /** how much of the photo the front hides on each side */
  overlap: number
  /** room round the photo in the rebate, on each side */
  play: number
  material: { thickness: number; kerf: number }
  /** the glass or acrylic in front of the photo, 0 for none */
  glass: number
  /** the photo with any mount behind it */
  photoStack: number
  hang: 'none' | 'keyhole'
  lines: FrameLines
  /** text to engrave in the bottom border, y downward with its baseline at 0 and centred on x = 0 */
  text: { subpaths: Subpath[]; capHeight: number } | null
}

export interface FramePart {
  name: string
  /** y upward, centred on the photo */
  face: Region
  count: number
}

export interface Frame {
  outside: { width: number; height: number }
  window: { width: number; height: number }
  rebate: { width: number; height: number }
  /** the layers from the front: the front, then the rebate layers */
  layers: number
  thickness: number
  /** how deep the rebate is, and what it has to hold */
  depth: number
  holds: number
  front: FramePart
  parts: FramePart[]
  /** the engraving and score lines on the front, y upward */
  lines: Subpath[]
  text: Subpath[]
  warnings: string[]
  notes: string[]
}

/** The least material to leave in a rim, or beside a hole. */
const LEAST = 6
/** The back is this much smaller than the rebate on every side, so it drops in. */
const BACK_PLAY = 0.3
/** The score lines round the window: how far out from it, and between two. */
const LINE_IN = 3
const LINE_GAP = 2.5
/** A turn button: long, wide, and its screw hole. */
const BUTTON = { length: 22, width: 9, hole: 1.5 }
/** The keyhole: the head of the nail goes through the round, and it hangs in the slot. */
const KEY = { head: 4.5, neck: 2, rise: 9 }

const mm = (v: number): string => String(+v.toFixed(1))

/** A rounded rectangle centred on 0,0, its corners `r`, fine enough for the tolerance. */
function roundedRect(w: number, h: number, r: number): Ring {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  if (rr < 0.01) {
    return [
      { x: -w / 2, y: -h / 2 },
      { x: w / 2, y: -h / 2 },
      { x: w / 2, y: h / 2 },
      { x: -w / 2, y: h / 2 }
    ]
  }
  const steps = Math.max(4, Math.ceil(Math.PI / 2 / Math.acos(Math.max(0, 1 - 0.02 / rr))))
  const ring: Ring = []
  const corners: [number, number, number][] = [
    [w / 2 - rr, -h / 2 + rr, -Math.PI / 2],
    [w / 2 - rr, h / 2 - rr, 0],
    [-w / 2 + rr, h / 2 - rr, Math.PI / 2],
    [-w / 2 + rr, -h / 2 + rr, Math.PI]
  ]
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (Math.PI / 2) * (i / steps)
      ring.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) })
    }
  }
  return ring
}

/** An ellipse centred on 0,0. */
function ellipse(w: number, h: number): Ring {
  const r = Math.max(w, h) / 2
  return circle(0, 0, r).map((p) => ({ x: (p.x * w) / 2 / r, y: (p.y * h) / 2 / r }))
}

/** The shape of the frame at a size: the window, the rebate or the outside. `grown` is how far it is from the window. */
function shapeAt(o: FrameOptions, w: number, h: number, grown: number): Ring {
  if (o.shape === 'oval') return ellipse(w, h)
  if (o.shape === 'rounded') return roundedRect(w, h, Math.max(0, o.corner + grown))
  return roundedRect(w, h, 0)
}

export function makeFrame(o: FrameOptions): Frame {
  const t = o.material.thickness
  const { width: pw, height: ph } = o.photo
  if (!(pw > 0 && ph > 0)) throw new Error('The photo needs a width and a height.')
  if (!(t > 0)) throw new Error('The material needs a thickness.')
  if (!(o.overlap >= 0 && o.play >= 0)) throw new Error('The overlap and the play cannot be less than nothing.')
  if (!(o.glass >= 0 && o.photoStack >= 0)) throw new Error('The glass and the photo cannot be thinner than nothing.')
  const ww = pw - 2 * o.overlap
  const wh = ph - 2 * o.overlap
  if (ww < 10 || wh < 10) throw new Error('The front hides so much of the photo that no window is left.')
  const rw = pw + 2 * o.play
  const rh = ph + 2 * o.play
  const ow = ww + 2 * o.border
  const oh = wh + 2 * o.border
  const rim = o.border - o.overlap - o.play
  if (rim < LEAST) throw new Error(`The frame is too narrow: only ${mm(rim)} mm is left beside the rebate. Make it at least ${mm(LEAST + o.overlap + o.play)} mm wide.`)

  const outer = shapeAt(o, ow, oh, o.border)
  const window = shapeAt(o, ww, wh, 0)
  const rebate = shapeAt(o, rw, rh, o.overlap + o.play)
  const front: FramePart = { name: 'Front', face: subtract([outer], [window]), count: 1 }

  // the rebate holds the glass, the photo and the back, which is cut from the same material
  const holds = o.glass + o.photoStack + t
  const deep = Math.max(1, Math.ceil(holds / t - 0.05))
  const depth = deep * t
  const parts: FramePart[] = [{ name: 'Rebate layer', face: subtract([outer], [rebate]), count: deep }]

  // the back drops into the rebate; a keyhole to hang it by
  let back: Region = [shapeAt(o, rw - 2 * BACK_PLAY, rh - 2 * BACK_PLAY, o.overlap + o.play - BACK_PLAY)]
  if (o.hang === 'keyhole') {
    const y = rh / 2 - Math.max(LEAST + KEY.head, rh * 0.22)
    const slot: Ring = [
      { x: -KEY.neck / 2, y },
      { x: KEY.neck / 2, y },
      { x: KEY.neck / 2, y: y + KEY.rise },
      { x: -KEY.neck / 2, y: y + KEY.rise }
    ]
    back = subtract(subtract(back, [circle(0, y, KEY.head / 2)]), [slot, circle(0, y + KEY.rise, KEY.neck / 2)])
  }
  parts.push({ name: 'Back', face: back, count: 1 })
  // turn buttons, screwed to the back of the last layer, turn over the back to hold it
  const bl = BUTTON.length
  const button = subtract([roundedRect(bl, BUTTON.width, BUTTON.width / 2)], [circle(-bl / 2 + BUTTON.width / 2, 0, BUTTON.hole / 2)])
  parts.push({ name: 'Turn button', face: button, count: 4 })

  // score lines round the window, and text in the bottom border
  const lines: Subpath[] = []
  const rings = o.lines === 'none' ? [] : o.lines === 'one' ? [LINE_IN] : [LINE_IN, LINE_IN + LINE_GAP]
  for (const d of rings) lines.push(...regionToCurves([shapeAt(o, ww + 2 * d, wh + 2 * d, d)]))
  let text: Subpath[] = []
  const warnings: string[] = []
  if (o.text && o.text.subpaths.length > 0) {
    // y downward in the text, upward here: in the middle of the bottom border, under any lines
    const inner = o.lines === 'none' ? 0 : rings[rings.length - 1]
    const middle = -wh / 2 - inner - (o.border - inner) / 2
    const box = extendBox(emptyBox(), o.text.subpaths)
    const mid = (box.minY + box.maxY) / 2
    const dx = -(box.minX + box.maxX) / 2
    text = o.text.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + dx, y: middle - (p.y - mid) })))
    const room = o.shape === 'oval' ? ww * 0.6 : ww
    if (box.maxX - box.minX > room) warnings.push('The text is wider than the bottom of the frame: make it smaller or shorter.')
    if (box.maxY - box.minY > o.border - inner - 2) warnings.push('The text is taller than the bottom border has room for.')
  }

  const ratio = Math.max(ow, oh) / t
  if (ratio > 120) warnings.push(`A frame ${mm(Math.max(ow, oh))} mm across from ${mm(t)} mm material may bow: use thicker material, or glue the layers well.`)
  if (o.play < 0.3) warnings.push(`With ${mm(o.play)} mm of play the glass may not go into the rebate.`)
  if (o.overlap < 1.5) warnings.push(`The front hides only ${mm(o.overlap)} mm of the photo: a crooked edge shows.`)
  const notes = [
    `The rebate is ${deep} ${deep === 1 ? 'layer' : 'layers'} deep (${mm(depth)} mm) for ${o.glass > 0 ? `${mm(o.glass)} mm of glass, ` : ''}${mm(o.photoStack)} mm of photo and the ${mm(t)} mm back.`,
    'Glue the rebate layers behind the front, edges in line. Lay in the glass, the photo and the back, and screw the turn buttons to the last layer so they turn over the back.'
  ]
  if (o.shape === 'oval') notes.push('Trim the photo to the oval of the back before it goes in.')
  return {
    outside: { width: ow, height: oh },
    window: { width: ww, height: wh },
    rebate: { width: rw, height: rh },
    layers: 1 + deep,
    thickness: t,
    depth,
    holds,
    front,
    parts,
    lines,
    text,
    warnings,
    notes
  }
}

/** y upward and centred to y downward with the box at 0,0. */
function toPage(region: Region): { region: Region; box: Rect } {
  const b = regionBounds(region) ?? { x: 0, y: 0, width: 0, height: 0 }
  return { region: region.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y }))), box: b }
}

/** Every part but the front, for a number of frames, grown for the kerf as the crate maker's sheets take them. */
export function framePieces(f: Frame, count: number, kerf: number): Piece[] {
  const out: Piece[] = []
  for (const part of f.parts) {
    const { region, box } = toPage(grow(part.face, kerf / 2))
    const piece = { name: part.name, outline: region, width: box.width, height: box.height, area: regionArea(part.face) }
    for (let i = 0; i < part.count * count; i++) out.push(piece)
  }
  return out
}

/** The front as a file: the engraving first, the score lines, and the cut last; drawn for the kerf. */
export function frontFile(f: Frame, kerf: number, margin = 2): { group: FlatGroup; page: Rect } {
  const grown = grow(f.front.face, kerf / 2)
  const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
  const map = (p: { x: number; y: number }): { x: number; y: number } => ({ x: p.x - b.x + margin, y: b.y + b.height - p.y + margin })
  const cut: FlatNode = { type: 'path', subpaths: regionToCurves(grown.map((ring) => ring.map(map))), style: cutStyle() }
  const children: FlatNode[] = []
  if (f.text.length) children.push({ type: 'group', id: 'engrave', label: 'Engrave', children: [{ type: 'path', subpaths: f.text.map((sp) => mapSubpath(sp, map)), style: engraveStyle() }] })
  if (f.lines.length) children.push({ type: 'group', id: 'score', label: 'Score', children: [{ type: 'path', subpaths: f.lines.map((sp) => mapSubpath(sp, map)), style: scoreStyle() }] })
  children.push({ type: 'group', id: 'cut', label: 'Cut', children: [cut] })
  return { group: { type: 'group', children }, page: { x: 0, y: 0, width: b.width + 2 * margin, height: b.height + 2 * margin } }
}

/** The layers standing up for the 3D view, the front nearest, `apart` between them to show how they go. */
export function assembleFrame(f: Frame, apart = 0): { face: Region; origin: [number, number, number]; u: [number, number, number]; v: [number, number, number]; w: [number, number, number] }[] {
  const t = f.thickness
  const at = (face: Region, k: number): { face: Region; origin: [number, number, number]; u: [number, number, number]; v: [number, number, number]; w: [number, number, number] } => ({
    face,
    origin: [0, k * (t + apart), f.outside.height / 2],
    u: [1, 0, 0],
    v: [0, 0, 1],
    w: [0, 1, 0]
  })
  const out = [at(f.front.face, 0)]
  const rebate = f.parts[0]
  for (let k = 1; k <= rebate.count; k++) out.push(at(rebate.face, k))
  // the back sits in the last rebate layer, or behind them all when pulled apart
  out.push(at(f.parts[1].face, apart > 0 ? rebate.count + 1.5 : rebate.count))
  return out
}
