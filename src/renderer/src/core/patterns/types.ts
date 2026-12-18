/**
 * Generated patterns: a sheet of honeycomb, scales, waves and the like that
 * joins up with itself where its left and right edges meet, so it can go right
 * round a tumbler without a visible seam.
 *
 * Everything is in millimetres with y downward, and the sheet's top-left corner
 * at 0,0. The sheet is one turn of the tumbler wide.
 */

import type { Pt } from '../bezier/cubic'
import type { FlatGroup, Rect } from '../svg/types'

export type SheetPatternKind = 'honeycomb' | 'scales' | 'waves' | 'chevrons' | 'contours' | 'cells' | 'dots' | 'guilloche'

export const SHEET_PATTERN_KINDS: SheetPatternKind[] = ['honeycomb', 'scales', 'waves', 'chevrons', 'contours', 'cells', 'dots', 'guilloche']

/** What one kind of pattern is drawn with. Each kind keeps its own, so trying another kind does not lose them. */
export interface SheetPatternStyle {
  /** the size of one repeat across: a cell, a scale, a wave, a zigzag, or from dot to dot */
  size: number
  /** how thick the lines are; for dots, how wide the largest dot is */
  line: number
  /** from one row of lines to the next (waves, zigzags, contour lines, guilloche bands) */
  gap: number
  /** how tall a wave, a zigzag or a guilloche band is */
  rise: number
  /** guilloche: the lines woven into each band */
  strands: number
  /** honeycomb and cells: how round the corners are, 0 (sharp) to 1 (as round as they go) */
  round: number
  /** how irregular the pattern is, 0 (regular) to 1 */
  variety: number
  /** the same seed gives the same pattern every time */
  seed: number
  /** how much the pattern thins out toward one end, 0 (not at all) to 1 (to nothing) */
  fade: number
  fadeToward: 'top' | 'bottom'
  /** engrave the spaces between the lines instead of the lines */
  invert: boolean
  /** honeycomb and cells: leave out the cells that the top or the bottom edge of the sheet would cut */
  whole: boolean
}

export interface SheetPatternInput extends SheetPatternStyle {
  kind: SheetPatternKind
  width: number
  height: number
  /** shapes to engrave, or plain lines to score */
  output: 'fill' | 'lines'
  /**
   * How large the drawing comes out on the tumbler at a height of the sheet, 1
   * being as drawn. A wrap is smaller toward the narrow end. Left out for flat work.
   */
  scaleAt?: (y: number) => number
  /**
   * Draw for the tumbler: lines are drawn thicker where the wrap makes them
   * smaller, so they come out the same all the way down. Cells, dots and contour
   * lines, which need no strict repeat, also keep their size.
   */
  even: boolean
  /** move the pattern this far to the right, bringing the join into the sheet (to look at it) */
  shift?: number
}

/** A centre line, drawn at the line thickness. */
export interface DraftLine {
  points: Pt[]
  closed: boolean
  /** a curve cut into short straight pieces, as opposed to a line with real corners */
  smooth: boolean
  /**
   * The height of the row a line belongs to, for lines that run across the
   * sheet. Such a line fades out whole, where its row does, and not in dashes
   * where it rises and dips through the height at which the fade ends.
   */
  row?: number
}

export interface DraftDisc {
  x: number
  y: number
  /** 1 for a dot of full size */
  size: number
}

/** A pattern before it is given its thickness: what each kind makes. */
export interface Draft {
  lines: DraftLine[]
  discs: DraftDisc[]
  /** cells whose walls are the pattern, each a convex outline */
  cells: Pt[][] | null
  corners: 'round' | 'pointed'
  /** how often the pattern repeats across the sheet, or 0 when it does not repeat */
  repeats: number
  /** what was drawn: cells, scales, lines or dots */
  count: number
}

export interface SheetPattern {
  group: FlatGroup
  bounds: Rect
  /** how often the pattern repeats across the sheet, or 0 when it does not repeat */
  repeats: number
  /** the width of one repeat, or 0 when the pattern does not repeat */
  repeatWidth: number
  /** cells, scales, lines or dots drawn */
  count: number
  /** the part of the sheet that is engraved, 0 to 1; 0 for lines to score */
  coverage: number
  /** the thinnest and thickest a line is drawn; for dots, the smallest and largest dot */
  thinnest: number
  thickest: number
}

/** More shapes than this take too long to make and to engrave. */
export const MAX_SHAPES = 20000
/** Lines and dots thinner than this are left out: a fade ends there. */
export const FINEST = 0.05

export const SHEET_PATTERN_DEFAULTS: Record<SheetPatternKind, SheetPatternStyle> = {
  honeycomb: { size: 10, line: 0.8, gap: 5, rise: 4, strands: 6, round: 0, variety: 0, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: true },
  scales: { size: 12, line: 0.6, gap: 5, rise: 4, strands: 6, round: 0, variety: 0, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: false },
  waves: { size: 30, line: 0.6, gap: 6, rise: 6, strands: 6, round: 0, variety: 0, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: false },
  chevrons: { size: 16, line: 1, gap: 8, rise: 8, strands: 6, round: 0, variety: 0, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: false },
  contours: { size: 30, line: 0.4, gap: 4, rise: 4, strands: 6, round: 0, variety: 0.4, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: false },
  cells: { size: 10, line: 0.8, gap: 5, rise: 4, strands: 6, round: 0.3, variety: 0.8, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: true },
  dots: { size: 3, line: 2.4, gap: 5, rise: 4, strands: 6, round: 0, variety: 0, seed: 1, fade: 0.85, fadeToward: 'bottom', invert: false, whole: false },
  guilloche: { size: 40, line: 0.3, gap: 16, rise: 12, strands: 6, round: 0, variety: 0.5, seed: 1, fade: 0, fadeToward: 'bottom', invert: false, whole: false }
}

/**
 * Which of the settings a kind of pattern listens to. Size and line thickness always count.
 * The kinds with round corners are the ones made of cells, which can also be kept whole at the edges.
 */
export const SHEET_PATTERN_USES: Record<SheetPatternKind, { gap: boolean; rise: boolean; strands: boolean; round: boolean; variety: boolean; seed: boolean; strict: boolean }> = {
  honeycomb: { gap: false, rise: false, strands: false, round: true, variety: false, seed: false, strict: true },
  scales: { gap: false, rise: false, strands: false, round: false, variety: false, seed: false, strict: true },
  waves: { gap: true, rise: true, strands: false, round: false, variety: true, seed: true, strict: true },
  chevrons: { gap: true, rise: true, strands: false, round: false, variety: false, seed: false, strict: true },
  contours: { gap: true, rise: false, strands: false, round: false, variety: true, seed: true, strict: false },
  cells: { gap: false, rise: false, strands: false, round: true, variety: true, seed: true, strict: false },
  dots: { gap: false, rise: false, strands: false, round: false, variety: true, seed: true, strict: false },
  guilloche: { gap: true, rise: true, strands: true, round: false, variety: true, seed: false, strict: true }
}
