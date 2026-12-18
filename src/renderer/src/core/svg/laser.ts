/**
 * Colours that tell cutting from engraving in files the app generates. Laser
 * software sorts shapes into layers by colour, so each job gets its own:
 * red lines are cut, blue lines are scored (a light line, for labels and
 * marks), black is engraved, and green lines are guides that are not lasered.
 * xTool Studio puts every colour of an imported file on a layer of its own.
 */

import type { PathStyle } from './types'

export const CUT_COLOR = '#ff0000'
export const SCORE_COLOR = '#0000ff'
export const ENGRAVE_COLOR = '#000000'
/** Lines that only show where things go. Their layer is set to be ignored at the laser. */
export const GUIDE_COLOR = '#00a651'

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

/** A line that shows a position and is not lasered. */
export function guideStyle(): PathStyle {
  return line(GUIDE_COLOR)
}

/** A filled area the laser engraves. */
export function engraveStyle(): PathStyle {
  return { fill: ENGRAVE_COLOR, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
}
