import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BoxKind, BoxOptions, LanternPattern, LidKind } from '../../core/box/box'
import type { BedPreset } from '../../core/jig/layout'
import type { Material } from '../../core/materials'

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

/** The material a box is cut from: a saved one, or as typed in. */
export function boxMaterial(s: BoxSettings, materials: Material[]): { thickness: number; kerf: number; material: Material | null } {
  const material = materials.find((m) => m.id === s.materialId) ?? null
  return material ? { thickness: material.thickness, kerf: (material.kerfX + material.kerfY) / 2, material } : { thickness: s.thickness, kerf: s.kerf, material: null }
}

/** The box the settings ask for. The dividers tool reads it too, to fit dividers inside. */
export function boxOptionsOf(s: BoxSettings, materials: Material[]): BoxOptions {
  const { thickness, kerf } = boxMaterial(s, materials)
  return {
    kind: s.kind,
    length: s.length,
    width: s.width,
    height: s.height,
    measure: s.measure,
    material: { thickness, kerf },
    fit: s.fit,
    finger: s.finger,
    lid: s.lid,
    play: s.kind === 'drawers' ? s.drawerPlay : s.lidPlay,
    drawers: s.drawers,
    pull: { width: s.pullWidth, height: s.pullHeight },
    lantern: { pattern: s.pattern, size: s.patternSize, bar: s.bar, border: s.border, top: s.lanternTop, light: s.light }
  }
}
