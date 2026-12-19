import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { TRACE_DEFAULTS, type TraceOptions } from '../../core/trace/trace'

export type TraceOutput = 'engrave' | 'cut' | 'score'

export interface TraceSettings extends TraceOptions {
  /** the longest side of the picture is traced at this many pixels */
  detail: number
  output: TraceOutput
  /** the picture shown under the outlines */
  showPicture: boolean
}

export const TRACE_SETTINGS: TraceSettings = { ...TRACE_DEFAULTS, detail: 800, output: 'engrave', showPicture: false }

export const useTraceSettings = create<TraceSettings & { patch(p: Partial<TraceSettings>): void; reset(): void }>()(
  persist(
    (set) => ({
      ...TRACE_SETTINGS,
      patch: (p) => set(p),
      reset: () => set(TRACE_SETTINGS)
    }),
    { name: 'engraving-tools:image-trace', version: 1 }
  )
)

/** The picture that was opened. Not saved: it is opened again from its file when needed. */
export const useTracePicture = create<{
  name: string | null
  bitmap: ImageBitmap | null
  /** for showing under the outlines */
  href: string | null
  open(name: string, bitmap: ImageBitmap, href: string): void
}>((set) => ({
  name: null,
  bitmap: null,
  href: null,
  open: (name, bitmap, href) => set({ name, bitmap, href })
}))
