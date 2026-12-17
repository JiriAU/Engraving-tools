import { create } from 'zustand'

export type StepId = 'tumbler' | 'design' | 'template' | 'artwork' | 'rotary' | 'export'

export interface StepInfo {
  id: StepId
  title: string
  /** what the step is for, shown before it has been opened */
  hint: string
  /** the preview that shows this step's choices best; none leaves the preview as it is */
  view?: '2d' | '3d'
}

/**
 * The job in the order it is done: first at the desk (what the tumbler is,
 * what goes on it, drawing and loading the artwork), then at the laser.
 */
export const STEPS: StepInfo[] = [
  { id: 'tumbler', title: 'Tumbler', hint: 'Measure the tumbler and enter its shape', view: '3d' },
  { id: 'design', title: 'Design', hint: 'Logo, pattern or wrap, its size and where it sits', view: '3d' },
  { id: 'template', title: 'Template', hint: 'Optional: a blank file at the artwork size', view: '2d' },
  { id: 'artwork', title: 'Artwork', hint: 'Open your SVG, PNG or JPG', view: '2d' },
  { id: 'rotary', title: 'Rotary', hint: 'Chuck or roller, diameter and tilt' },
  { id: 'export', title: 'Export', hint: 'Save the file for xTool Studio', view: '2d' }
]

export function stepNumber(id: StepId): number {
  return STEPS.findIndex((s) => s.id === id) + 1
}

interface WizardStore {
  /** index of the open step */
  step: number
  /** the furthest step opened so far */
  reached: number
  goTo(index: number): void
}

/**
 * Where the user is in the guide. Not saved: the app opens at the first step
 * with the previous settings filled in, ready for the next tumbler.
 */
export const useWizard = create<WizardStore>((set) => ({
  step: 0,
  reached: 0,
  goTo: (index) =>
    set((s) => {
      const step = Math.min(STEPS.length - 1, Math.max(0, index))
      return { step, reached: Math.max(s.reached, step) }
    })
}))
