/**
 * The waveform as a file: the shape itself, a line of text under it, and a QR
 * code that links to the recording, beside it, under it, or in the middle of
 * a ring. Millimetres, y downward, the waveform's box starting at 0,0.
 */

import { type Subpath, emptyBox, extendBox, mapSubpath } from '../bezier/cubic'
import type { QrMatrix } from '../qr/encode'
import { type QrEngrave, engravedCells, mergeCells, squareSize } from '../qr/outline'
import { cutStyle, engraveStyle } from '../svg/laser'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'
import type { WaveShape } from './shapes'

/** Where the code goes. In the middle only fits a ring; elsewhere it goes beside the waveform. */
export type QrPlace = 'right' | 'below' | 'inside'

export interface ArtQr {
  code: QrMatrix
  /** the width of the code with its empty border */
  side: number
  place: QrPlace
  engrave: QrEngrave
}

export interface ArtCaption {
  /** the line at its size, its baseline at y = 0 */
  subpaths: Subpath[]
  /** the height of its capitals, which sets the room above it */
  capHeight: number
}

export interface ArtOptions {
  /** the waveform is cut out (a red line) rather than engraved (black) */
  cut: boolean
  qr: ArtQr | null
  caption: ArtCaption | null
  /** room between the waveform, the text and the code */
  gap: number
}

export interface WaveArt {
  group: FlatGroup
  /** the area of the file */
  page: Rect
  /** where the code went, and its size there; null without a code */
  qr: { x: number; y: number; side: number; place: QrPlace } | null
}

/** Room left around the artwork on the saved page. */
export const PAGE_MARGIN = 2

/** The largest code, empty border included, that fits in the middle of a ring with this much room. */
export function qrInside(hollow: number): number {
  // a square in a circle: its corners touch the circle; keep a little off it
  return Math.max(0, (hollow / Math.SQRT2) * 0.96)
}

function moved(subpaths: Subpath[], dx: number, dy: number, k = 1): Subpath[] {
  return subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x * k + dx, y: p.y * k + dy })))
}

export function waveArt(wave: WaveShape, o: ArtOptions): WaveArt {
  const children: FlatNode[] = []
  children.push({
    type: 'group',
    id: 'waveform',
    label: o.cut ? 'Cut' : 'Engrave',
    children: [{ type: 'path', subpaths: wave.subpaths, style: o.cut ? cutStyle() : engraveStyle() }]
  })
  const box = extendBox(emptyBox(), wave.subpaths)
  box.minX = Math.min(box.minX, 0)
  box.minY = Math.min(box.minY, 0)
  box.maxX = Math.max(box.maxX, wave.width)
  box.maxY = Math.max(box.maxY, wave.height)
  // the lowest thing so far, for what goes under it
  let bottom = wave.height

  if (o.caption && o.caption.subpaths.length > 0) {
    const ink = extendBox(emptyBox(), o.caption.subpaths)
    const dx = wave.width / 2 - (ink.minX + ink.maxX) / 2
    const dy = bottom + o.gap + o.caption.capHeight
    const subpaths = moved(o.caption.subpaths, dx, dy)
    children.push({ type: 'group', id: 'caption', label: 'Text', children: [{ type: 'path', subpaths, style: engraveStyle() }] })
    extendBox(box, subpaths)
    bottom = Math.max(dy, dy + ink.maxY)
  }

  let placed: WaveArt['qr'] = null
  if (o.qr && o.qr.side > 0) {
    const inside = o.qr.place === 'inside' && wave.hollow > 0
    const place: QrPlace = inside ? 'inside' : o.qr.place === 'inside' ? 'right' : o.qr.place
    const side = inside ? Math.min(o.qr.side, qrInside(wave.hollow)) : o.qr.side
    const x = place === 'right' ? wave.width + o.gap : wave.width / 2 - side / 2
    const y = place === 'right' ? wave.height / 2 - side / 2 : place === 'inside' ? wave.height / 2 - side / 2 : bottom + o.gap
    const k = squareSize(o.qr.code, side)
    const subpaths = moved(mergeCells(engravedCells(o.qr.code, o.qr.engrave)), x, y, k)
    children.push({ type: 'group', id: 'qr-code', label: 'QR code', children: [{ type: 'path', subpaths, style: engraveStyle() }] })
    // the empty border belongs to the code, so the page holds all of it
    box.minX = Math.min(box.minX, x)
    box.minY = Math.min(box.minY, y)
    box.maxX = Math.max(box.maxX, x + side)
    box.maxY = Math.max(box.maxY, y + side)
    placed = { x, y, side, place }
  }

  const page = {
    x: box.minX - PAGE_MARGIN,
    y: box.minY - PAGE_MARGIN,
    width: box.maxX - box.minX + 2 * PAGE_MARGIN,
    height: box.maxY - box.minY + 2 * PAGE_MARGIN
  }
  return { group: { type: 'group', children }, page, qr: placed }
}
