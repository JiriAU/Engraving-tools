/**
 * Names in bulk: a list of names, each set in a font and placed in the design
 * rectangle, so the same job can be saved once per name.
 */

import { type Subpath, emptyBox, extendBox, mapSubpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { regionOf } from '../shape/region'
import { engraveStyle } from '../svg/laser'
import type { FlatGroup } from '../svg/types'
import type { TextFont } from './font'

export interface NameRow {
  name: string
  /** a second line for this name only, or an empty string */
  second: string
}

/**
 * One name per line. A second line for a name follows after a tab (as pasted
 * from two spreadsheet columns) or a vertical bar. Empty lines are skipped.
 */
export function parseNames(text: string): NameRow[] {
  const rows: NameRow[] = []
  for (const line of text.split(/\r?\n/)) {
    const cut = line.search(/[\t|]/)
    const name = (cut < 0 ? line : line.slice(0, cut)).replace(/\s+/g, ' ').trim()
    const second = cut < 0 ? '' : line.slice(cut + 1).replace(/[\t|]/g, ' ').replace(/\s+/g, ' ').trim()
    if (name !== '') rows.push({ name, second })
  }
  return rows
}

/**
 * A list from a spreadsheet saved as CSV: the first column is the name and the
 * second, if there is one, its second line. Returns the list in the form
 * parseNames reads.
 */
export function listFromCsv(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  // the separator is whichever of these the file uses most
  const count = (ch: string): number => lines.reduce((n, l) => n + l.split(ch).length - 1, 0)
  const sep = [';', '\t', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',')
  const cells = (line: string): string[] => {
    const out: string[] = []
    let cell = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cell += '"'
          i++
        } else if (ch === '"') quoted = false
        else cell += ch
      } else if (ch === '"' && cell === '') quoted = true
      else if (ch === sep) {
        out.push(cell)
        cell = ''
      } else cell += ch
    }
    out.push(cell)
    return out.map((c) => c.replace(/[\t|]/g, ' ').trim())
  }
  return lines
    .map(cells)
    .filter((c) => c[0] !== '')
    .map((c) => (c[1] ? `${c[0]}\t${c[1]}` : c[0]))
    .join('\n')
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * A file name for each row, made from its name: safe on Windows, macOS and
 * Linux, and different for every row even when two people share a name.
 */
export function fileNames(rows: NameRow[]): string[] {
  const used = new Set<string>()
  return rows.map((row) => {
    let base = row.name
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/, '')
      .trim()
      .slice(0, 80)
      .trim()
    if (base === '' || /^_+$/.test(base)) base = 'name'
    if (RESERVED.test(base)) base = `_${base}`
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`
    used.add(name.toLowerCase())
    return name
  })
}

export interface NameStyle {
  /** height of the name's capital letters, in millimetres */
  capHeight: number
  /** second line used for every name that does not bring its own; empty for none */
  second: string
  /** height of the second line's capital letters */
  secondHeight: number
  /** where the middle of the name sits, from the middle of the design: right and down are positive */
  dx: number
  dy: number
  /** the widest a name may be; 0 means the width of the design */
  maxWidth: number
  /** long names: shrink to fit the width, or keep their height and run wider */
  rule: 'shrink' | 'wider'
}

export interface NameFit {
  /** width of the lettering as it will be engraved */
  width: number
  /** below 1 when the name was shrunk to fit */
  scale: number
  /** wider than allowed, because long names keep their height */
  tooWide: boolean
  /** reaches outside the design rectangle */
  outside: boolean
  /** characters the font has no shape for */
  missing: string[]
}

export interface PlacedName extends NameFit {
  /** the lettering in design millimetres, welded into clean outlines */
  group: FlatGroup
}

interface Block {
  subpaths: Subpath[]
  fit: NameFit
}

interface Line {
  subpaths: Subpath[]
  minX: number
  maxX: number
}

/** A line of text at a capital height, its baseline at y = 0, with the extent of its ink. */
function line(font: TextFont, text: string, capHeight: number): Line {
  const k = capHeight / font.capHeight
  const subpaths = font.run(text).subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x * k, y: p.y * k })))
  const box = extendBox(emptyBox(), subpaths)
  return subpaths.length > 0 ? { subpaths, minX: box.minX, maxX: box.maxX } : { subpaths, minX: 0, maxX: 0 }
}

/** Room between the first line's baseline and the top of the second line's capitals, as a share of the first line's height. */
const LINE_GAP = 0.5

function block(font: TextFont, row: NameRow, style: NameStyle, design: { width: number; height: number }): Block {
  if (!(style.capHeight > 0)) throw new Error('Enter the letter height.')
  const secondText = row.second !== '' ? row.second : style.second.trim()
  const first = line(font, row.name, style.capHeight)
  const second = secondText !== '' && style.secondHeight > 0 ? line(font, secondText, style.secondHeight) : null
  const missing = font.missing(row.name + secondText)

  // The block runs from the top of the first line's capitals to the last baseline.
  const gap = second ? LINE_GAP * style.capHeight + style.secondHeight : 0
  const height = style.capHeight + gap
  const natural = Math.max(first.maxX - first.minX, second ? second.maxX - second.minX : 0)
  const limit = style.maxWidth > 0 ? style.maxWidth : design.width
  const over = natural > limit + 1e-9
  const scale = over && style.rule === 'shrink' && natural > 0 ? limit / natural : 1

  const cx = design.width / 2 + style.dx
  const cy = design.height / 2 + style.dy
  const top = cy - (height * scale) / 2
  // each line is centred on its own ink, so a swash on one side does not push the name off centre
  const place = (l: Line, baseline: number): Subpath[] => {
    const mid = (l.minX + l.maxX) / 2
    return l.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: cx + (p.x - mid) * scale, y: top + (baseline + p.y) * scale })))
  }
  const subpaths = [...place(first, style.capHeight), ...(second ? place(second, height) : [])]
  const box = extendBox(emptyBox(), subpaths)
  const outside = subpaths.length > 0 && (box.minX < -1e-6 || box.minY < -1e-6 || box.maxX > design.width + 1e-6 || box.maxY > design.height + 1e-6)
  return { subpaths, fit: { width: natural * scale, scale, tooWide: over && style.rule === 'wider', outside, missing } }
}

/** How a name fits, without drawing it. Quick enough to run over a whole list. */
export function fitName(font: TextFont, row: NameRow, style: NameStyle, design: { width: number; height: number }): NameFit {
  return block(font, row, style, design).fit
}

/**
 * A name as lettering in the design rectangle. The letters are welded:
 * overlapping parts, as in script fonts where each letter runs into the next,
 * are merged into one outline, so no laser software can leave the overlaps
 * unengraved.
 */
export function placeName(font: TextFont, row: NameRow, style: NameStyle, design: { width: number; height: number }): PlacedName {
  const b = block(font, row, style, design)
  const welded = regionToCurves(regionOf(b.subpaths, 'nonzero'))
  return {
    ...b.fit,
    group: { type: 'group', id: 'name', label: 'Name', children: welded.length > 0 ? [{ type: 'path', subpaths: welded, style: engraveStyle() }] : [] }
  }
}

export interface ListSummary {
  count: number
  /** names shrunk to fit the width */
  shrunk: number
  /** the smallest scale any name was shrunk to */
  smallest: number
  tooWide: string[]
  outside: string[]
  /** characters missing from the font, with the first name that needs each */
  missing: { char: string; name: string }[]
  /** index of the widest name before any shrinking, or -1 for an empty list */
  longest: number
}

/** What to tell the user about the whole list before it is saved. */
export function summarize(font: TextFont, rows: NameRow[], style: NameStyle, design: { width: number; height: number }): ListSummary {
  const out: ListSummary = { count: rows.length, shrunk: 0, smallest: 1, tooWide: [], outside: [], missing: [], longest: -1 }
  let widest = -1
  rows.forEach((row, i) => {
    const fit = fitName(font, row, style, design)
    const natural = fit.scale > 0 ? fit.width / fit.scale : fit.width
    if (natural > widest) {
      widest = natural
      out.longest = i
    }
    if (fit.scale < 1) {
      out.shrunk++
      out.smallest = Math.min(out.smallest, fit.scale)
    }
    if (fit.tooWide) out.tooWide.push(row.name)
    else if (fit.outside) out.outside.push(row.name)
    for (const char of fit.missing) if (!out.missing.some((m) => m.char === char)) out.missing.push({ char, name: row.name })
  })
  return out
}
