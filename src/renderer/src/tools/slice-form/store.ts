import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BedPreset } from '../../core/jig/layout'
import type { BuiltIn, Mesh } from '../../core/sliceform/mesh'

export interface SliceFormSettings {
  /** a shape made in the tool, or the model read from a file */
  shape: BuiltIn | 'file'
  size: number
  across: number
  along: number
  /** the file's model has y up, as many programs save it */
  yUp: boolean
  materialId: string
  thickness: number
  kerf: number
  fit: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: '3d' | 'sheets'
  apart: boolean
}

/** A sphere 150 mm across in six slices each way, from 3 mm material. */
export const SLICE_DEFAULTS: SliceFormSettings = {
  shape: 'sphere',
  size: 150,
  across: 6,
  along: 6,
  yUp: false,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  fit: 0,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: '3d',
  apart: false
}

export const useSliceForm = create<SliceFormSettings & { patch(p: Partial<SliceFormSettings>): void }>()(
  persist(
    (set) => ({
      ...SLICE_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:slice-form', version: 1 }
  )
)

/** The model read from a file, kept while the app is open (not saved: it can be large). */
export const useSliceModel = create<{ model: { name: string; mesh: Mesh } | null; set(model: { name: string; mesh: Mesh } | null): void }>((set) => ({
  model: null,
  set: (model) => set({ model })
}))
