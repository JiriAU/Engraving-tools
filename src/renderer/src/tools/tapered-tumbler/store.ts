import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { LayoutInput, MachineInput, Variant } from '../../core/geometry/layout'
import type { PatternInput, PatternShape } from '../../core/geometry/pattern'
import { type ProfilePoint, coneProfile, pointsFromSlant } from '../../core/geometry/profile'
import type { FitBox, FitMode } from '../../core/svg/document'
import type { RimDirection } from '../../core/svg/serialize'
import { SETTINGS_VERSION, migrateSettings } from './settingsMigration'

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

/** The pattern settings that are saved. The shapes themselves come from the loaded artwork. */
export type PatternSettings = Omit<PatternInput, 'shapes'>

export interface Settings {
  units: LengthUnit
  /** how diameters are entered and shown */
  measure: 'diameter' | 'circumference'
  profile: ProfileState
  variant: Variant
  logo: LayoutInput['logo'] & { lockAspect: boolean }
  pattern: PatternSettings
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
    /** 3D preview: colour of the tumbler's coating */
    bodyColor: string
    /** 3D preview: colour of the engraved graphics */
    graphicColor: string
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
  pattern: {
    top: 15,
    bottom: 15,
    layout: 'grid',
    size: 25,
    mapping: 'level',
    columns: 8,
    rows: 4,
    rowFill: 'count',
    shift: 0.5,
    count: 20,
    minGap: 3,
    keepApart: true,
    arc: 360,
    turns: 3,
    spiralDir: 'right',
    rotation: 0,
    shrink: false,
    order: 'sequence',
    seam: 'split',
    random: { seed: 1, position: 0, rotation: 0, size: 0, skip: 0 }
  },
  continuous: { top: 15, bottom: 15, mapping: 'conformal', trueAt: 0.5, seamAdjust: 0 },
  rotary: 'chuck',
  machine: { dRefMode: 'centre', dRefCustom: 80, dRefAt: 0, tiltMode: 'auto', tiltCustomDeg: 0 },
  shimSpan: 200,
  output: { rim: 'left', mirror: false, pngDpi: 254, designDpi: 72 },
  artworkFit: 'contain',
  artworkBox: 'artboard',
  // the graphics start as bare steel showing through the coating
  view: { tab: '2d', corrected: true, showFrame: true, bodyColor: '#1f3a5f', graphicColor: '#dfe3e8' }
}

interface Actions {
  patch(p: Partial<Settings>): void
  patchProfile(p: Partial<ProfileState>): void
  patchLogo(p: Partial<Settings['logo']>): void
  patchPattern(p: Partial<PatternSettings>): void
  patchRandom(p: Partial<PatternSettings['random']>): void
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
      patchPattern: (p) => set((s) => ({ pattern: { ...s.pattern, ...p } })),
      patchRandom: (p) => set((s) => ({ pattern: { ...s.pattern, random: { ...s.pattern.random, ...p } } })),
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
      version: SETTINGS_VERSION,
      migrate: (saved, version) => migrateSettings(saved, version),
      // settings saved by an older version keep working when new ones are added
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<Settings>
        return {
          ...current,
          ...s,
          profile: { ...current.profile, ...s.profile },
          logo: { ...current.logo, ...s.logo },
          pattern: { ...current.pattern, ...s.pattern, random: { ...current.pattern.random, ...s.pattern?.random } },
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

export function toLayoutInput(s: Settings, shapes: PatternShape[] = []): LayoutInput {
  return {
    profilePoints: profilePoints(s.profile),
    variant: s.variant,
    logo: { width: s.logo.width, height: s.logo.height, top: s.logo.top, mapping: s.logo.mapping },
    pattern: { ...s.pattern, shapes },
    continuous: s.continuous,
    machine: s.machine
  }
}
