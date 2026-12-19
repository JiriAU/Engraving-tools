import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { FrameLines, FrameShape } from '../../core/frame/frame'
import type { BedPreset } from '../../core/jig/layout'

export interface FrameSettings {
  photoWidth: number
  photoHeight: number
  shape: FrameShape
  border: number
  corner: number
  overlap: number
  play: number
  /** id of the saved material it is cut from, or an empty string when it is typed in */
  materialId: string
  thickness: number
  kerf: number
  glass: number
  photoStack: number
  hang: 'none' | 'keyhole'
  lines: FrameLines
  text: string
  textHeight: number
  fontId: string
  fontLabel: string
  count: number
  bed: BedPreset
  sheetWidth: number
  sheetHeight: number
  view: 'front' | '3d' | 'sheets'
  apart: boolean
}

/** A frame for a 6 x 4 inch photo, standing up, 25 mm wide, from 3 mm plywood with 2 mm acrylic in front. */
export const FRAME_DEFAULTS: FrameSettings = {
  photoWidth: 102,
  photoHeight: 152,
  shape: 'rectangle',
  border: 25,
  corner: 8,
  overlap: 4,
  play: 1,
  materialId: '',
  thickness: 3,
  kerf: 0.15,
  glass: 2,
  photoStack: 0.5,
  hang: 'keyhole',
  lines: 'none',
  text: '',
  textHeight: 6,
  fontId: '',
  fontLabel: '',
  count: 1,
  bed: 's1-40w',
  sheetWidth: 498,
  sheetHeight: 319,
  view: 'front',
  apart: false
}

/** Photo sizes people print, in millimetres, standing up. */
export const PHOTO_SIZES: { id: string; label: string; width: number; height: number }[] = [
  { id: '4x6', label: '4 × 6 in (10 × 15 cm)', width: 102, height: 152 },
  { id: '5x7', label: '5 × 7 in (13 × 18 cm)', width: 127, height: 178 },
  { id: '8x10', label: '8 × 10 in (20 × 25 cm)', width: 203, height: 254 },
  { id: 'a5', label: 'A5 (148 × 210 mm)', width: 148, height: 210 },
  { id: 'a4', label: 'A4 (210 × 297 mm)', width: 210, height: 297 },
  { id: 'sq', label: 'Square 5 × 5 in', width: 127, height: 127 },
  { id: 'instax', label: 'Instax mini picture (54 × 86 mm)', width: 54, height: 86 }
]

export const useFrameMaker = create<FrameSettings & { patch(p: Partial<FrameSettings>): void }>()(
  persist(
    (set) => ({
      ...FRAME_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:frame-maker', version: 1 }
  )
)
