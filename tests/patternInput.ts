import type { PatternInput } from '../src/renderer/src/core/geometry'

/** A plain grid of one square shape, used wherever a test needs some pattern. */
export const PATTERN: PatternInput = {
  top: 10,
  bottom: 10,
  layout: 'grid',
  size: 20,
  mapping: 'level',
  columns: 8,
  rows: 4,
  rowFill: 'count',
  shift: 0.5,
  count: 20,
  minGap: 2,
  turns: 2,
  spiralDir: 'right',
  rotation: 0,
  shrink: false,
  order: 'sequence',
  seam: 'split',
  random: { seed: 7, position: 0, rotation: 0, size: 0, skip: 0 },
  shapes: [{ aspect: 1, scale: 1 }]
}
