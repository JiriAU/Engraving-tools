import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { StandStyle } from '../../core/stands/stand'

export interface StandSettings {
  style: StandStyle
  signWidth: number
  signHeight: number
  signThickness: number
  /** degrees back from upright, for feet and the easel */
  lean: number
  /** id of the saved material the stand is cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  /** play in every slot */
  fit: number
  baseMargin: number
  baseDepth: number
  baseRadius: number
  tongue: boolean
  tongueLength: number
  layers: number
  footDepth: number
  footHeight: number
  slotDepth: number
  easelDepth: number
  restHeight: number
  spacing: number
  boughtLength: number
  boughtWidth: number
  boughtDepth: number
  clearance: number
  cornerRadius: number
}

export const STAND_DEFAULTS: StandSettings = {
  style: 'feet',
  signWidth: 200,
  signHeight: 120,
  signThickness: 3,
  lean: 8,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  fit: 0,
  baseMargin: 15,
  baseDepth: 60,
  baseRadius: 6,
  tongue: false,
  tongueLength: 80,
  layers: 2,
  footDepth: 70,
  footHeight: 25,
  slotDepth: 12,
  easelDepth: 110,
  restHeight: 80,
  spacing: 110,
  boughtLength: 100,
  boughtWidth: 3.2,
  boughtDepth: 10,
  clearance: 0.5,
  cornerRadius: 8
}

export const useStand = create<StandSettings & { patch(p: Partial<StandSettings>): void }>()(
  persist(
    (set) => ({
      ...STAND_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:stand-maker', version: 1 }
  )
)
