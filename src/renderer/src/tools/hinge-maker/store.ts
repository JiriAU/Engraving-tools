import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface HingeSettings {
  radius: number
  angle: number
  width: number
  before: number
  after: number
  /** id of the saved material it is cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  spacing: number
  cut: number
  bridge: number
  view: 'panel' | 'strips'
}

/** A 90 degree bend round a 15 mm radius in 3 mm plywood, 100 mm wide, with 40 mm flat each side. */
export const HINGE_DEFAULTS: HingeSettings = {
  radius: 15,
  angle: 90,
  width: 100,
  before: 40,
  after: 40,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  spacing: 1.5,
  cut: 20,
  bridge: 3,
  view: 'panel'
}

export const useHingeMaker = create<HingeSettings & { patch(p: Partial<HingeSettings>): void }>()(
  persist(
    (set) => ({
      ...HINGE_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:hinge-maker', version: 1 }
  )
)
