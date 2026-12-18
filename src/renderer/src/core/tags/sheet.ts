/**
 * A batch of tags laid out on sheets of material, and the file for each
 * sheet: engraving in black, scored lines in blue and cut lines in red, so the
 * laser software puts each job on a layer of its own.
 */

import { type Subpath, mapSubpath } from '../bezier/cubic'
import { transformGroup } from '../svg/document'
import { cutStyle, engraveStyle, guideStyle, scoreStyle } from '../svg/laser'
import { translate } from '../svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../svg/types'
import { type TagArt, type TagFrame, holePath } from './tag'

export interface SheetOptions {
  /** size of the sheet of material, or of the laser's bed */
  width: number
  height: number
  /** kept clear along the edges of the sheet */
  margin: number
  /** material left between two tags */
  gap: number
}

export interface SheetLayout {
  cols: number
  rows: number
  perSheet: number
  sheets: number
  /** top-left corner of each place on a sheet, row by row */
  places: { x: number; y: number }[]
  warnings: string[]
}

/** Work out the grid for `count` tags. Throws a readable message when a tag does not fit on the sheet. */
export function layoutSheets(tag: { width: number; height: number }, count: number, o: SheetOptions): SheetLayout {
  if (!(o.width > 0) || !(o.height > 0)) throw new Error('Enter the size of the sheet.')
  if (o.margin < 0 || o.gap < 0) throw new Error('The margin and the gap cannot be negative.')
  const fit = (sheet: number, item: number): number => Math.floor((sheet - 2 * o.margin + o.gap + 1e-9) / (item + o.gap))
  const cols = fit(o.width, tag.width)
  const rows = fit(o.height, tag.height)
  if (cols < 1 || rows < 1) throw new Error('One tag does not fit on the sheet with this margin.')
  const places: { x: number; y: number }[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) places.push({ x: o.margin + c * (tag.width + o.gap), y: o.margin + r * (tag.height + o.gap) })
  }
  const warnings: string[] = []
  if (o.gap < 1) warnings.push('With less than 1 mm between tags the cuts run together and the edges scorch.')
  const perSheet = cols * rows
  return { cols, rows, perSheet, sheets: Math.max(1, Math.ceil(count / perSheet)), places, warnings }
}

function moved(subpaths: Subpath[], x: number, y: number): Subpath[] {
  return subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + x, y: p.y + y })))
}

/**
 * One sheet's file. `tags` are the tags on this sheet, in order. The groups
 * are in the order the laser should work: engraving first, the cut last, so
 * nothing moves before it is finished.
 */
export function sheetFile(frame: TagFrame, tags: TagArt[], layout: SheetLayout, sheet: SheetOptions, cut: boolean): { group: FlatGroup; page: Rect } {
  const engrave: FlatNode[] = []
  const score: Subpath[] = []
  const edge: Subpath[] = []
  tags.forEach((tag, i) => {
    const at = layout.places[i]
    if (!at) return
    const own: FlatNode[] = []
    if (frame.borderBand.length > 0) own.push({ type: 'path', subpaths: moved(frame.borderBand, at.x, at.y), style: engraveStyle() })
    if (frame.logo) own.push(transformGroup({ type: 'group', children: frame.logo.group.children }, translate(at.x, at.y)))
    if (tag.qr.length > 0) own.push({ type: 'path', subpaths: moved(tag.qr, at.x, at.y), style: engraveStyle() })
    if (tag.text.length > 0) own.push({ type: 'path', subpaths: moved(tag.text, at.x, at.y), style: engraveStyle() })
    if (own.length > 0) engrave.push({ type: 'group', children: own })
    score.push(...moved(frame.borderLine, at.x, at.y))
    edge.push(...moved(frame.outline, at.x, at.y), ...frame.holes.flatMap((h) => moved(holePath(h), at.x, at.y)))
  })
  const children: FlatNode[] = []
  if (engrave.length > 0) children.push({ type: 'group', id: 'engrave', label: 'Engrave', children: engrave })
  if (score.length > 0) children.push({ type: 'group', id: 'score', label: 'Score', children: [{ type: 'path', subpaths: score, style: scoreStyle() }] })
  if (edge.length > 0) {
    children.push(
      cut
        ? { type: 'group', id: 'cut', label: 'Cut', children: [{ type: 'path', subpaths: edge, style: cutStyle() }] }
        : { type: 'group', id: 'guide', label: 'Guide', children: [{ type: 'path', subpaths: edge, style: guideStyle() }] }
    )
  }
  return { group: { type: 'group', children }, page: { x: 0, y: 0, width: sheet.width, height: sheet.height } }
}

/** A single tag as a drawing of its own, for looking at the design up close. */
export function tagPreview(frame: TagFrame, tag: TagArt, cut: boolean): { group: FlatGroup; page: Rect } {
  const one: SheetLayout = { cols: 1, rows: 1, perSheet: 1, sheets: 1, places: [{ x: 0, y: 0 }], warnings: [] }
  return sheetFile(frame, [tag], one, { width: frame.width, height: frame.height, margin: 0, gap: 0 }, cut)
}

/** Names for the files of a batch: one name when it is a single sheet, numbered when there are more. */
export function sheetFileNames(base: string, sheets: number): string[] {
  const safe =
    base
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/, '')
      .trim()
      .slice(0, 60)
      .trim() || 'tags'
  if (sheets <= 1) return [`${safe}.svg`]
  const digits = String(sheets).length
  return Array.from({ length: sheets }, (_, i) => `${safe} sheet ${String(i + 1).padStart(digits, '0')}.svg`)
}
