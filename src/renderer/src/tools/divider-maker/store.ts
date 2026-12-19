import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DividerEnds } from '../../core/dividers/dividers'
import type { BedPreset } from '../../core/jig/layout'

/** Where the size of the room comes from: typed in, or the crate or box made in those tools. */
export type RoomSource = 'typed' | 'crate' | 'box'

export interface DividerSettings {
  source: RoomSource
  /** the room inside, when typed in */
  length: number
  width: number
  height: number
  /** the walls' thickness, when typed in */
  wall: number
  /** id of the saved material the dividers are cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  fit: number
  lower: number
  alongEqual: boolean
  alongCount: number
  /** the width of each compartment along the length but the last, which takes the rest */
  alongWidths: number[]
  acrossEqual: boolean
  acrossCount: number
  acrossWidths: number[]
  ends: DividerEnds
  play: number
  count: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: 'plan' | '3d' | 'sheets'
  apart: boolean
}

/** Eight compartments in a drawer of 200 x 120 mm inside. */
export const DIVIDER_DEFAULTS: DividerSettings = {
  source: 'typed',
  length: 200,
  width: 120,
  height: 60,
  wall: 3,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  fit: 0,
  lower: 3,
  alongEqual: true,
  alongCount: 4,
  alongWidths: [],
  acrossEqual: true,
  acrossCount: 2,
  acrossWidths: [],
  ends: 'loose',
  play: 0.5,
  count: 1,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: 'plan',
  apart: false
}

/**
 * The widths of all compartments but the last, for `count` of them across a room `total` wide:
 * those already set are kept, and new ones get an equal share of the room.
 */
export function sizedWidths(widths: number[], count: number, total: number, t: number): number[] {
  const n = Math.max(1, Math.round(count))
  const share = Math.max(1, Math.round((total - (n - 1) * t) / n))
  return Array.from({ length: n - 1 }, (_, i) => widths[i] ?? share)
}

export const useDividers = create<DividerSettings & { patch(p: Partial<DividerSettings>): void }>()(
  persist(
    (set) => ({
      ...DIVIDER_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:divider-maker', version: 1 }
  )
)
