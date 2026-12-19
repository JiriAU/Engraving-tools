/**
 * Size sets: one design moved from the tumbler it was made on to other tumblers,
 * such as a 20, 30 and 40 oz of the same range. Each target gets its own layout
 * input, so its file is corrected for its own taper.
 */

import type { LayoutInput } from './layout'
import { type ProfileModel, buildProfile, diameterAt } from './profile'

/**
 * How the design changes size from tumbler to tumbler:
 * - same: the same millimetres everywhere, at the same distance from the rim
 * - height: the same share of the tumbler's height (size and place grow with the height)
 * - around: the same share of the way round, so it covers the same angle; its place
 *   from the rim follows the height
 */
export type SizeScale = 'same' | 'height' | 'around'

export const SIZE_SCALES: { id: SizeScale; label: string }[] = [
  { id: 'same', label: 'Same size' },
  { id: 'height', label: 'Same share of the height' },
  { id: 'around', label: 'Same share of the way round' }
]

export interface SizedInput {
  input: LayoutInput
  /** how much larger the design is drawn on the target than on the original */
  factor: number
  /** why this target may not come out as hoped; the layout itself may still refuse it */
  warnings: string[]
}

/** The surface distance from the rim to the middle of the part of the tumbler the design is on. */
function middleOf(input: LayoutInput, profile: ProfileModel): number {
  if (input.variant === 'logo') return input.logo.top + input.logo.height / 2
  const band = input.variant === 'pattern' ? input.pattern : input.continuous
  return (band.top + (profile.length - band.bottom)) / 2
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000
}

/**
 * The layout input for the same design on another tumbler. `input` is the design as set
 * up on its own tumbler; `target` is the other tumbler's layout input with everything else
 * (its profile, zones and machine) already in place. Only the size and place of the design
 * are taken from `input`.
 */
export function sizeFor(input: LayoutInput, target: LayoutInput, scale: SizeScale): SizedInput {
  const from = buildProfile(input.profilePoints)
  const to = buildProfile(target.profilePoints)
  const along = scale === 'same' ? 1 : to.length / from.length
  let factor = along
  if (scale === 'same') factor = 1
  if (scale === 'around') {
    const sFrom = Math.min(from.length, Math.max(0, middleOf(input, from)))
    const sTo = (sFrom / from.length) * to.length
    factor = diameterAt(to, sTo) / diameterAt(from, sFrom)
  }
  const place = (v: number): number => round(v * along)
  const size = (v: number): number => round(v * factor)

  const out: LayoutInput = {
    ...target,
    variant: input.variant,
    logo: { ...input.logo, top: place(input.logo.top), width: size(input.logo.width), height: size(input.logo.height) },
    pattern: {
      ...input.pattern,
      top: place(input.pattern.top),
      bottom: place(input.pattern.bottom),
      size: size(input.pattern.size),
      minGap: size(input.pattern.minGap)
    },
    continuous: { ...input.continuous, top: place(input.continuous.top), bottom: place(input.continuous.bottom) }
  }

  const warnings: string[] = []
  if (out.variant === 'logo') {
    const bottom = out.logo.top + out.logo.height
    if (bottom > to.length + 1e-6) warnings.push(`The design runs ${round(bottom - to.length)} mm past the bottom of this tumbler.`)
  } else {
    const band = out.variant === 'pattern' ? out.pattern : out.continuous
    if (band.top + band.bottom >= to.length) warnings.push('There is no room left between the top and bottom margins on this tumbler.')
  }
  return { input: out, factor, warnings }
}

/** A tumbler's name as part of a file name: letters, digits, spaces, dots and dashes only. */
export function sizeFileName(base: string, tumbler: string): string {
  const clean = tumbler.replace(/[^\w\-. ]+/g, '_').replace(/\s+/g, ' ').trim() || 'tumbler'
  return `${base} ${clean}`
}
