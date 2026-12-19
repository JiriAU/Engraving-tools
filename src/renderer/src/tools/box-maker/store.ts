import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BoxKind, LanternPattern, LidKind } from '../../core/box/box'
import type { BedPreset } from '../../core/jig/layout'

export interface BoxSettings {
  kind: BoxKind
  measure: 'inside' | 'outside'
  length: number
  width: number
  height: number
  /** id of the saved material it is cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  /** play in every joint */
  fit: number
  finger: number
  lid: LidKind
  /** room for a sliding lid in its rails */
  lidPlay: number
  drawers: number
  /** room round each drawer in the carcass */
  drawerPlay: number
  pullWidth: number
  pullHeight: number
  pattern: LanternPattern
  patternSize: number
  bar: number
  border: number
  lanternTop: 'open' | 'vent'
  light: number
  /** how many to cut */
  count: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: '3d' | 'sheets'
  apart: boolean
  /** the size last used for each kind, so that drawers and a lantern each keep a size that suits them */
  sizes: Record<BoxKind, BoxSize>
}

export interface BoxSize {
  length: number
  width: number
  height: number
}

/** A small box with a lift-off lid that fits one sheet of an xTool S1. */
export const BOX_DEFAULTS: BoxSettings = {
  kind: 'box',
  measure: 'inside',
  length: 150,
  width: 100,
  height: 60,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  fit: 0,
  finger: 10,
  lid: 'lift',
  lidPlay: 0.5,
  drawers: 3,
  drawerPlay: 1,
  pullWidth: 30,
  pullHeight: 12,
  pattern: 'honeycomb',
  patternSize: 18,
  bar: 3.5,
  border: 10,
  lanternTop: 'vent',
  light: 40,
  count: 1,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: '3d',
  apart: false,
  sizes: {
    box: { length: 150, width: 100, height: 60 },
    drawers: { length: 150, width: 120, height: 130 },
    lantern: { length: 90, width: 90, height: 140 }
  }
}

/** Switch to another kind: the size in use is kept for this kind, and the other kind's own size comes back. */
export function switchKind(s: BoxSettings, kind: BoxKind): Partial<BoxSettings> {
  if (kind === s.kind) return {}
  const sizes = { ...BOX_DEFAULTS.sizes, ...s.sizes, [s.kind]: { length: s.length, width: s.width, height: s.height } }
  return { kind, sizes, ...sizes[kind] }
}

export const useBoxMaker = create<BoxSettings & { patch(p: Partial<BoxSettings>): void }>()(
  persist(
    (set) => ({
      ...BOX_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:box-maker', version: 1 }
  )
)
