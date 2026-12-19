import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BedPreset } from '../../core/jig/layout'
import type { BoardShape, LetterSpacing, Lift, LoosePart } from '../../core/namepuzzle/namePuzzle'

export interface NamePuzzleSettings {
  name: string
  fontId: string
  fontLabel: string
  /** height of the capitals */
  height: number
  spacing: LetterSpacing
  overlap: number
  gap: number
  board: BoardShape
  margin: number
  corner: number
  lift: Lift
  notch: number
  knob: number
  loose: LoosePart
  bridge: number
  /** engrave the letters' shapes on the base, to match them to */
  engraveBase: boolean
  materialId: string
  kerf: number
  fit: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
}

/** "Emma" in 60 mm capitals, touching, on a rectangular board with finger notches. */
export const NAME_PUZZLE_SETTINGS: NamePuzzleSettings = {
  name: 'Emma',
  fontId: '',
  fontLabel: '',
  height: 60,
  spacing: 'touching',
  overlap: 2,
  gap: 6,
  board: 'rectangle',
  margin: 20,
  corner: 10,
  lift: 'notches',
  notch: 9,
  knob: 12,
  loose: 'join',
  bridge: 5,
  engraveBase: true,
  materialId: '',
  kerf: 0.15,
  fit: 0.25,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319
}

export const useNamePuzzle = create<NamePuzzleSettings & { patch(p: Partial<NamePuzzleSettings>): void }>()(
  persist(
    (set) => ({
      ...NAME_PUZZLE_SETTINGS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:name-puzzle', version: 1 }
  )
)
