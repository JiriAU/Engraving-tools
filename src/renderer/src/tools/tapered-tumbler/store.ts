import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { LayoutInput, MachineInput, Variant } from '../../core/geometry/layout'
import { type ProfilePoint, coneProfile, pointsFromSlant } from '../../core/geometry/profile'
import type { FitBox, FitMode } from '../../core/svg/document'
import type { RimDirection } from '../../core/svg/serialize'

export type LengthUnit = 'mm' | 'in'
export type HeightKind = 'vertical' | 'slant'

export interface ProfileState {
  /** one cone, or several straight sections */
  mode: 'cone' | 'sections'
  rimD: number
  baseD: number
  height: number
  heightKind: HeightKind
  /** sections mode: distance from the rim and diameter at each change of shape */
  rows: { dist: number; d: number }[]
  rowsKind: HeightKind
}

export interface Settings {
  units: LengthUnit
  /** how diameters are entered and shown */
  measure: 'diameter' | 'circumference'
  profile: ProfileState
  variant: Variant
  logo: LayoutInput['logo'] & { lockAspect: boolean }
  wrap: LayoutInput['wrap']
  continuous: LayoutInput['continuous']
  rotary: 'chuck' | 'roller'
  machine: MachineInput
  /** distance between the rotary's pivot and the point that is lifted, for the lift readout */
  shimSpan: number
  output: {
    rim: RimDirection
    mirror: boolean
    pngDpi: number
    /** user units per inch for files meant for the drawing program */
    designDpi: 72 | 96
  }
  artworkFit: FitMode
  artworkBox: FitBox
  view: {
    tab: '2d' | '3d'
    corrected: boolean
    showFrame: boolean
    bodyColor: string
  }
}

export const DEFAULTS: Settings = {
  units: 'mm',
  measure: 'diameter',
  profile: {
    mode: 'cone',
    rimD: 89,
    baseD: 70,
    height: 175,
    heightKind: 'vertical',
    rows: [
      { dist: 0, d: 89 },
      { dist: 110, d: 89 },
      { dist: 175, d: 70 }
    ],
    rowsKind: 'vertical'
  },
  variant: 'logo',
  logo: { width: 60, height: 60, top: 40, mapping: 'level', lockAspect: true },
  wrap: { top: 15, bottom: 15, fit: 1 },
  continuous: { top: 15, bottom: 15, mapping: 'conformal', trueAt: 0.5, seamAdjust: 0 },
  rotary: 'chuck',
  machine: { dRefMode: 'centre', dRefCustom: 80, dRefAt: 0, tiltMode: 'auto', tiltCustomDeg: 0 },
  shimSpan: 200,
  output: { rim: 'left', mirror: false, pngDpi: 254, designDpi: 72 },
  artworkFit: 'contain',
  artworkBox: 'artboard',
  view: { tab: '2d', corrected: true, showFrame: true, bodyColor: '#1f3a5f' }
}

interface Actions {
  patch(p: Partial<Settings>): void
  patchProfile(p: Partial<ProfileState>): void
  patchLogo(p: Partial<Settings['logo']>): void
  patchWrap(p: Partial<Settings['wrap']>): void
  patchContinuous(p: Partial<Settings['continuous']>): void
  patchMachine(p: Partial<MachineInput>): void
  patchOutput(p: Partial<Settings['output']>): void
  patchView(p: Partial<Settings['view']>): void
  setRotary(r: Settings['rotary']): void
  reset(): void
}

export const useSettings = create<Settings & Actions>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      patch: (p) => set(p),
      patchProfile: (p) => set((s) => ({ profile: { ...s.profile, ...p } })),
      patchLogo: (p) => set((s) => ({ logo: { ...s.logo, ...p } })),
      patchWrap: (p) => set((s) => ({ wrap: { ...s.wrap, ...p } })),
      patchContinuous: (p) => set((s) => ({ continuous: { ...s.continuous, ...p } })),
      patchMachine: (p) => set((s) => ({ machine: { ...s.machine, ...p } })),
      patchOutput: (p) => set((s) => ({ output: { ...s.output, ...p } })),
      patchView: (p) => set((s) => ({ view: { ...s.view, ...p } })),
      setRotary: (rotary) =>
        set((s) => {
          // A chuck works from a typed diameter; a roller from where its wheels touch.
          const mode = s.machine.dRefMode
          if (rotary === 'roller' && mode !== 'at' && mode !== 'custom') {
            return { rotary, machine: { ...s.machine, dRefMode: 'at' as const } }
          }
          if (rotary === 'chuck' && mode === 'at') {
            return { rotary, machine: { ...s.machine, dRefMode: 'centre' as const } }
          }
          return { rotary }
        }),
      reset: () => set(DEFAULTS)
    }),
    {
      name: 'engraving-tools:tapered-tumbler',
      version: 1,
      // settings saved by an older version keep working when new ones are added
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<Settings>
        return {
          ...current,
          ...s,
          profile: { ...current.profile, ...s.profile },
          logo: { ...current.logo, ...s.logo },
          wrap: { ...current.wrap, ...s.wrap },
          continuous: { ...current.continuous, ...s.continuous },
          machine: { ...current.machine, ...s.machine },
          output: { ...current.output, ...s.output },
          view: { ...current.view, ...s.view }
        }
      }
    }
  )
)

/** Profile points from what the user typed. Throws with a readable message when impossible. */
export function profilePoints(p: ProfileState): ProfilePoint[] {
  if (p.mode === 'cone') return coneProfile(p.rimD, p.baseD, p.height, p.heightKind).points
  if (p.rows.length < 2) throw new Error('Add at least two rows to describe the tumbler.')
  if (p.rowsKind === 'slant') return pointsFromSlant(p.rows.map((r) => ({ s: r.dist, d: r.d })))
  return p.rows.map((r) => ({ z: r.dist, d: r.d }))
}

export function toLayoutInput(s: Settings): LayoutInput {
  return {
    profilePoints: profilePoints(s.profile),
    variant: s.variant,
    logo: { width: s.logo.width, height: s.logo.height, top: s.logo.top, mapping: s.logo.mapping },
    wrap: s.wrap,
    continuous: s.continuous,
    machine: s.machine
  }
}
