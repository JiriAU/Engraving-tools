import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BedPreset } from '../../core/jig/layout'

export interface GearSettings {
  module: number
  pressure: number
  backlash: number
  /** the teeth of each gear in the train, in order */
  teeth: number[]
  hole: number
  plate: boolean
  plateHole: number
  rack: boolean
  rackTeeth: number
  rackHeight: number
  /** id of the saved material it is cut from, or an empty string when the kerf is typed in */
  materialId: string
  kerf: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: 'mesh' | 'sheets'
  /** how far the first gear is turned in the picture, in degrees */
  turn: number
}

/** A pair of gears, 2 to 1, with teeth of module 3 at 20 degrees, on 6 mm dowels held by a plate. */
export const GEAR_DEFAULTS: GearSettings = {
  module: 3,
  pressure: 20,
  backlash: 0.2,
  teeth: [18, 36],
  hole: 6.2,
  plate: true,
  plateHole: 6,
  rack: false,
  rackTeeth: 12,
  rackHeight: 10,
  materialId: '',
  kerf: 0.15,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: 'mesh',
  turn: 0
}

/** The most gears in a train. */
export const MOST_GEARS = 6

export const useGearMaker = create<GearSettings & { patch(p: Partial<GearSettings>): void }>()(
  persist(
    (set) => ({
      ...GEAR_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:gear-maker', version: 1 }
  )
)
