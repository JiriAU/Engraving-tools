import { create } from 'zustand'
import type { FindingKind } from '../../core/preflight/preflight'

/** Which finding of the artwork check the preview shows on its own; none shows every warning. */
export const usePreflightView = create<{ focus: FindingKind | null; setFocus(kind: FindingKind | null): void }>((set) => ({
  focus: null,
  setFocus: (focus) => set({ focus })
}))
