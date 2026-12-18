/** Lines of lettering at a real size: straight, or bent round a circle. */

import { type Subpath, emptyBox, extendBox, mapSubpath } from '../bezier/cubic'
import { regionToCurves } from '../shape/fitCurves'
import { regionOf } from '../shape/region'
import type { TextFont } from './font'

/** A straight line of text in millimetres, its baseline at y = 0, with the extent of its ink. */
export interface SetLine {
  subpaths: Subpath[]
  minX: number
  maxX: number
}

/** A line of text with capitals of the given height. */
export function setLine(font: TextFont, text: string, capHeight: number): SetLine {
  const k = capHeight / font.capHeight
  const subpaths = font.run(text).subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x * k, y: p.y * k })))
  const box = extendBox(emptyBox(), subpaths)
  return subpaths.length > 0 ? { subpaths, minX: box.minX, maxX: box.maxX } : { subpaths, minX: 0, maxX: 0 }
}

/**
 * Several lines of text under each other, the baseline of the first at y = 0.
 * `lineGap` is the room between the lines as a share of the letter height.
 * Every line is set against x = 0: starting there, centred on it, or ending
 * there. An empty line keeps its room.
 */
export function setBlock(font: TextFont, text: string, capHeight: number, lineGap: number, align: 'left' | 'centre' | 'right'): Subpath[] {
  const out: Subpath[] = []
  text.split(/\r?\n/).forEach((words, i) => {
    const line = setLine(font, words.trim(), capHeight)
    if (line.subpaths.length === 0) return
    const dx = align === 'left' ? -line.minX : align === 'right' ? -line.maxX : -(line.minX + line.maxX) / 2
    const dy = i * capHeight * (1 + lineGap)
    for (const sp of line.subpaths) out.push(mapSubpath(sp, (p) => ({ x: p.x + dx, y: p.y + dy })))
  })
  return out
}

export interface ArcLine {
  /** the lettering around a circle centred on 0,0 */
  subpaths: Subpath[]
  /** how much of the circle the text takes up, in radians */
  angle: number
  /** below 1 when the text was shrunk to stay within the widest angle */
  scale: number
}

/**
 * Text round a circle, each letter turned to follow it. Along the top the
 * letters stand on the circle and read left to right over the top; along the
 * bottom they hang inside it and read left to right under the bottom. The
 * text is centred on the top or the bottom point. Text that would take up
 * more than `maxAngle` is shrunk until it fits.
 */
export function arcLine(font: TextFont, text: string, capHeight: number, radius: number, side: 'top' | 'bottom', maxAngle = Math.PI): ArcLine {
  if (!(radius > 0)) return { subpaths: [], angle: 0, scale: 1 }
  const glyphs = font.glyphs(text)
  if (glyphs.length === 0) return { subpaths: [], angle: 0, scale: 1 }
  const last = glyphs[glyphs.length - 1]
  const length = last.x + last.advance
  let k = capHeight / font.capHeight
  let scale = 1
  if (length * k > radius * maxAngle) {
    scale = (radius * maxAngle) / (length * k)
    k *= scale
  }
  const total = length * k
  const subpaths: Subpath[] = []
  for (const g of glyphs) {
    // each letter is turned about the middle of its own width
    const mid = (g.x + g.advance / 2) * k
    const a = (mid - total / 2) / radius
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    for (const sp of g.subpaths) {
      subpaths.push(
        mapSubpath(sp, (p) => {
          const lx = (p.x - g.advance / 2) * k
          const ly = p.y * k
          if (side === 'top') {
            // upright at the top point, turning clockwise to the right of it
            return { x: radius * sin + lx * cos - ly * sin, y: -radius * cos + lx * sin + ly * cos }
          }
          // upright at the bottom point, turning anticlockwise to the right of it
          return { x: radius * sin + lx * cos + ly * sin, y: radius * cos - lx * sin + ly * cos }
        })
      )
    }
  }
  return { subpaths, angle: total / radius, scale }
}

/**
 * Lettering welded into clean outlines: overlapping parts, as in script fonts
 * where each letter runs into the next, become one shape, so no laser software
 * can leave the overlaps unengraved.
 */
export function weld(subpaths: Subpath[]): Subpath[] {
  return subpaths.length > 0 ? regionToCurves(regionOf(subpaths, 'nonzero')) : []
}
