/**
 * Colours that tell cutting from engraving in files the app generates. Laser
 * software sorts shapes into layers by colour, so each job gets its own:
 * red lines are cut, blue lines are scored (a light line, for labels and
 * marks), black is engraved, and green lines are guides that are not lasered.
 * xTool Studio puts every colour of an imported file on a layer of its own.
 */

import type { FlatGroup, FlatNode, PathStyle } from './types'

export const CUT_COLOR = '#ff0000'
/**
 * Two more colours for cut lines, for a file whose cuts have to be made in a
 * set order. Laser software plans the order inside a layer itself, so each
 * step gets a colour, and with it a layer, that can be put in order there.
 */
export const CUT_SECOND_COLOR = '#ff8000'
export const CUT_LAST_COLOR = '#b400ff'
export const SCORE_COLOR = '#0000ff'
export const ENGRAVE_COLOR = '#000000'
/** Lines that only show where things go. Their layer is set to be ignored at the laser. */
export const GUIDE_COLOR = '#00a651'

function line(color: string): PathStyle {
  return { fill: null, stroke: color, strokeWidth: 0.1, fillRule: 'nonzero', opacity: 1, extra: {} }
}

/** A line the laser cuts through. */
export function cutStyle(color: string = CUT_COLOR): PathStyle {
  return line(color)
}

/** A line the laser marks without cutting through. */
export function scoreStyle(): PathStyle {
  return line(SCORE_COLOR)
}

/** A line that shows a position and is not lasered. */
export function guideStyle(): PathStyle {
  return line(GUIDE_COLOR)
}

/** A filled area the laser engraves. */
export function engraveStyle(): PathStyle {
  return { fill: ENGRAVE_COLOR, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
}

const NAMED: Record<string, string> = { red: '#ff0000', blue: '#0000ff', black: '#000000', lime: '#00ff00', white: '#ffffff' }

/** A colour as written in a file, in the #rrggbb form the laser colours use. Unknown forms come back unchanged. */
export function normalizeColor(value: string): string {
  const v = value.trim().toLowerCase()
  if (NAMED[v]) return NAMED[v]
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  const rgb = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/.exec(v)
  if (rgb) {
    return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`
  }
  return v
}

/** Whether anything in the artwork is drawn in the given colour, which would land on the same layer at the laser. */
export function usesColor(group: FlatGroup, color: string): boolean {
  const want = normalizeColor(color)
  const visit = (n: FlatNode): boolean => {
    if (n.type === 'group') return n.children.some(visit)
    if (n.type === 'image') return false
    return (n.style.fill !== null && normalizeColor(n.style.fill) === want) || (n.style.stroke !== null && normalizeColor(n.style.stroke) === want)
  }
  return visit(group)
}
