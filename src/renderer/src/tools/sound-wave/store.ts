import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { QrEngrave } from '../../core/qr/outline'
import type { QrPlace } from '../../core/soundwave/art'
import type { Clip } from '../../core/soundwave/peaks'
import type { WaveSide, WaveStyle } from '../../core/soundwave/shapes'

export interface SoundWaveSettings {
  style: WaveStyle
  /** the number of bars, or of points along an outline */
  bars: number
  /** bars and outline */
  width: number
  height: number
  /** ring: across the tips of the tallest bars, and the circle they stand round */
  outer: number
  inner: number
  /** how much of its room a bar takes up; the rest is the gap */
  fill: number
  round: boolean
  side: WaveSide
  /** raises the quiet parts toward the loud ones, 0 to 1 */
  lift: number
  /** the shortest a bar is drawn */
  least: number
  job: 'engrave' | 'cut'
  /** join the bars with a strip (a band round a ring) */
  joined: boolean
  spine: number
  /** a line of text under the waveform; empty for none */
  caption: string
  fontId: string
  fontLabel: string
  /** the height of the text's capitals */
  captionHeight: number
  qr: boolean
  qrText: string
  qrPlace: QrPlace
  qrSide: number
  qrEngrave: QrEngrave
  /** room between the waveform, the text and the code */
  gap: number
}

export const SOUND_WAVE_DEFAULTS: SoundWaveSettings = {
  style: 'bars',
  bars: 64,
  width: 150,
  height: 40,
  outer: 100,
  inner: 40,
  fill: 0.6,
  round: true,
  side: 'both',
  lift: 0.3,
  least: 0.8,
  job: 'engrave',
  joined: false,
  spine: 2,
  caption: '',
  fontId: '',
  fontLabel: '',
  captionHeight: 6,
  qr: false,
  qrText: '',
  qrPlace: 'right',
  qrSide: 30,
  qrEngrave: 'squares',
  gap: 5
}

export const useSoundWave = create<SoundWaveSettings & { patch(p: Partial<SoundWaveSettings>): void }>()(
  persist(
    (set) => ({
      ...SOUND_WAVE_DEFAULTS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:sound-wave', version: 1 }
  )
)

/** The recording and the part of it in use. Kept while the app runs, and not from one run to the next. */
export interface Recording {
  name: string
  clip: Clip | null
  /** the part in use, in seconds */
  from: number
  to: number
  set(name: string, clip: Clip): void
  choose(from: number, to: number): void
}

export const useRecording = create<Recording>()((set) => ({
  name: '',
  clip: null,
  from: 0,
  to: 0,
  set: (name, clip) => set({ name, clip, from: 0, to: clip.samples.length / clip.rate }),
  choose: (from, to) => set({ from: Math.min(from, to), to: Math.max(from, to) })
}))
