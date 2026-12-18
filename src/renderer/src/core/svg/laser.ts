/**
 * Colours that tell cutting from engraving in files the app generates. Laser
 * software sorts shapes into layers by colour, so each job gets its own:
 * red lines are cut, blue lines are scored (a light line, for labels and
 * marks), black is engraved.
 */

import type { PathStyle } from './types'

export const CUT_COLOR = '#ff0000'
export const SCORE_COLOR = '#0000ff'
export const ENGRAVE_COLOR = '#000000'

function line(color: string): PathStyle {
  return { fill: null, stroke: color, strokeWidth: 0.1, fillRule: 'nonzero', opacity: 1, extra: {} }
}

/** A line the laser cuts through. */
export function cutStyle(): PathStyle {
  return line(CUT_COLOR)
}

/** A line the laser marks without cutting through. */
export function scoreStyle(): PathStyle {
  return line(SCORE_COLOR)
}

/** A filled area the laser engraves. */
export function engraveStyle(): PathStyle {
  return { fill: ENGRAVE_COLOR, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
}
