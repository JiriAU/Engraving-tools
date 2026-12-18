/**
 * A photo as vector marks: dots, lines or one spiral, thicker where the photo
 * is to be engraved more. Every mark is a filled outline, since that is what
 * a laser engraves, and the marks never lie on one another.
 */

import type { FlatGroup, Rect } from '../svg/types'

export type LineArtStyle = 'halftone' | 'hatch' | 'crosshatch' | 'spiral' | 'stipple'

export const LINE_ART_STYLES: LineArtStyle[] = ['halftone', 'hatch', 'crosshatch', 'spiral', 'stipple']

export interface LineArtLook {
  /** from one row of dots, one line or one turn of the spiral to the next */
  spacing: number
  /** how far the rows or the lines are turned, in degrees */
  angle: number
  /**
   * How much is engraved where the photo asks for everything, 0 to 1: the share of the
   * spacing the largest dot or the thickest line takes, or for stipple the share of the area.
   */
  fullness: number
  /** crosshatch: how many directions the lines run in, 2 to 4 */
  layers: number
  /** stipple: the size of a dot */
  dot: number
  /** spiral: carried on into the corners of the picture, where its edge cuts the turns */
  corners: boolean
  /** stipple: which of the endless scatterings */
  seed: number
}

export interface LineArtSettings extends LineArtLook {
  style: LineArtStyle
  /** the smallest line the laser draws: every mark is a little thicker than this, or left out */
  thinnest: number
}

/** How much of each pixel is to be engraved, 0 not at all to 1 fully, row by row from the top. */
export interface InkImage {
  data: Float32Array
  width: number
  height: number
}

export interface LineArt {
  group: FlatGroup
  bounds: Rect
  /** dots, lines, or the pieces of the spiral */
  marks: number
  /** curve segments in the file: what a laser program has to read */
  segments: number
  /** the share of the picture that is engraved, 0 to 1 */
  coverage: number
  /** stipple: more dots were asked for than are allowed, and the most allowed were made */
  capped: boolean
}

/**
 * How much thicker than the thinnest line the thinnest mark is drawn. A mark
 * exactly as wide as the laser's spot is on the edge of what it can draw, and
 * the artwork check would count it as too thin.
 */
export const SAFELY = 1.1

/** More marks than this make a file that is heavy to warp and to open in a laser program. */
export const MAX_MARKS = 30000

/** How each style starts. */
export const LINE_ART_DEFAULTS: Record<LineArtStyle, LineArtLook> = {
  halftone: { spacing: 1.2, angle: 45, fullness: 0.95, layers: 3, dot: 0.4, corners: false, seed: 1 },
  hatch: { spacing: 1, angle: 45, fullness: 0.9, layers: 3, dot: 0.4, corners: false, seed: 1 },
  crosshatch: { spacing: 1.2, angle: 45, fullness: 0.4, layers: 3, dot: 0.4, corners: false, seed: 1 },
  spiral: { spacing: 1, angle: 0, fullness: 0.9, layers: 3, dot: 0.4, corners: false, seed: 1 },
  stipple: { spacing: 1, angle: 0, fullness: 0.5, layers: 3, dot: 0.4, corners: false, seed: 1 }
}

/** Which settings a style has. */
export const LINE_ART_USES: Record<LineArtStyle, { spacing: boolean; angle: boolean; layers: boolean; dot: boolean; corners: boolean; seed: boolean }> = {
  halftone: { spacing: true, angle: true, layers: false, dot: false, corners: false, seed: false },
  hatch: { spacing: true, angle: true, layers: false, dot: false, corners: false, seed: false },
  crosshatch: { spacing: true, angle: true, layers: true, dot: false, corners: false, seed: false },
  spiral: { spacing: true, angle: false, layers: false, dot: false, corners: true, seed: false },
  stipple: { spacing: false, angle: false, layers: false, dot: true, corners: false, seed: true }
}
