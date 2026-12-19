import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CrateOptions, HandlePlace, SlatPlace } from '../../core/crate/crate'
import type { BedPreset } from '../../core/jig/layout'
import type { Material } from '../../core/materials'

export interface CrateSettings {
  measure: 'inside' | 'outside'
  length: number
  width: number
  height: number
  /** id of the saved material the crate is cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  /** play in every joint */
  fit: number
  finger: number
  stacking: boolean
  lid: boolean
  handles: HandlePlace
  handleWidth: number
  handleHeight: number
  handleFromTop: number
  slats: SlatPlace
  slatCount: number
  slatGap: number
  /** how many crates to cut */
  crates: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: '3d' | 'sheets'
  show: 'one' | 'stack' | 'apart'
}

/** A crate whose two sides and two ends fit one sheet of an xTool S1, and whose base fits another. */
export const CRATE_DEFAULTS: CrateSettings = {
  measure: 'inside',
  length: 280,
  width: 180,
  height: 120,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  fit: 0,
  finger: 12,
  stacking: true,
  lid: false,
  handles: 'ends',
  handleWidth: 90,
  handleHeight: 30,
  handleFromTop: 18,
  slats: 'none',
  slatCount: 3,
  slatGap: 12,
  crates: 1,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: '3d',
  show: 'stack'
}

export const useCrate = create<CrateSettings & { patch(p: Partial<CrateSettings>): void }>()(
  persist(
    (set) => ({
      ...CRATE_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:crate-maker', version: 1 }
  )
)

/** The material a crate is cut from: a saved one, or as typed in. */
export function crateMaterial(s: CrateSettings, materials: Material[]): { thickness: number; kerf: number; material: Material | null } {
  const material = materials.find((m) => m.id === s.materialId) ?? null
  return material ? { thickness: material.thickness, kerf: (material.kerfX + material.kerfY) / 2, material } : { thickness: s.thickness, kerf: s.kerf, material: null }
}

/** The crate the settings ask for. The dividers tool reads it too, to fit dividers inside. */
export function crateOptionsOf(s: CrateSettings, materials: Material[]): CrateOptions {
  const { thickness, kerf } = crateMaterial(s, materials)
  return {
    length: s.length,
    width: s.width,
    height: s.height,
    measure: s.measure,
    material: { thickness, kerf },
    fit: s.fit,
    finger: s.finger,
    stacking: s.stacking,
    lid: s.lid,
    handles: s.handles,
    handle: { width: s.handleWidth, height: s.handleHeight, fromTop: s.handleFromTop },
    slats: s.slats,
    slatCount: s.slatCount,
    slatGap: s.slatGap
  }
}
