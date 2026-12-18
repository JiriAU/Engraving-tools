import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BedPreset, ItemShape } from '../../core/jig/layout'

export interface JigSettings {
  bedPreset: BedPreset
  /** used when the preset is custom */
  bedW: number
  bedH: number
  shape: 'rect' | 'circle' | 'outline'
  rectW: number
  rectH: number
  rectRadius: number
  diameter: number
  clearance: number
  /** id of the saved material the jig is cut from, for its kerf; empty for none */
  materialId: string
  spacing: number
  margin: number
  /** fill the bed, or stop at `count` items */
  limited: boolean
  count: number
  numbered: boolean
}

export const JIG_DEFAULTS: JigSettings = {
  bedPreset: 's1-40w',
  bedW: 400,
  bedH: 300,
  shape: 'circle',
  rectW: 80,
  rectH: 50,
  rectRadius: 0,
  diameter: 100,
  clearance: 0.3,
  materialId: '',
  spacing: 5,
  margin: 10,
  limited: false,
  count: 6,
  numbered: true
}

export const useJig = create<JigSettings & { patch(p: Partial<JigSettings>): void }>()(
  persist(
    (set) => ({
      ...JIG_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:jig-layout', version: 1 }
  )
)

type Outline = Extract<ItemShape, { kind: 'outline' }>

/** The drawn outline that was opened. Not saved: it is opened again from its file when needed. */
export const useJigOutline = create<{ name: string | null; outline: Outline | null; set(name: string | null, outline: Outline | null): void }>((set) => ({
  name: null,
  outline: null,
  set: (name, outline) => set({ name, outline })
}))
