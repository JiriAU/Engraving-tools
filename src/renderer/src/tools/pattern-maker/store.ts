import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { SHEET_PATTERN_DEFAULTS, SHEET_PATTERN_KINDS, type SheetPatternKind, type SheetPatternStyle } from '../../core/patterns'

export interface PatternMakerSettings {
  kind: SheetPatternKind
  /** every kind keeps its own sizes, so trying another kind does not lose them */
  styles: Record<SheetPatternKind, SheetPatternStyle>
  /** shapes to engrave, or plain lines to score */
  output: 'fill' | 'lines'
  /** the sheet is the Continuous wrap of the tumbler in the tumbler tool, or a size typed in */
  sheet: 'tumbler' | 'custom'
  width: number
  height: number
  /** draw for the tumbler, so the pattern comes out even all the way down */
  even: boolean
  /** preview: move the join to the middle of the picture, to look at it */
  showJoin: boolean
}

export const PATTERN_MAKER_DEFAULTS: PatternMakerSettings = {
  kind: 'honeycomb',
  styles: SHEET_PATTERN_DEFAULTS,
  output: 'fill',
  sheet: 'tumbler',
  width: 250,
  height: 120,
  even: true,
  showJoin: false
}

interface Actions {
  patch(p: Partial<PatternMakerSettings>): void
  /** change the sizes of the kind that is chosen */
  patchStyle(p: Partial<SheetPatternStyle>): void
  /** put the chosen kind back to what it starts as */
  resetStyle(): void
}

/** What the pattern maker was last set to. These are preferences of the app, not part of a project. */
export const usePatternMaker = create<PatternMakerSettings & Actions>()(
  persist(
    (set) => ({
      ...PATTERN_MAKER_DEFAULTS,
      patch: (p) => set(p),
      patchStyle: (p) => set((s) => ({ styles: { ...s.styles, [s.kind]: { ...s.styles[s.kind], ...p } } })),
      resetStyle: () => set((s) => ({ styles: { ...s.styles, [s.kind]: SHEET_PATTERN_DEFAULTS[s.kind] } }))
    }),
    {
      name: 'engraving-tools:pattern-maker',
      version: 1,
      // settings saved by an older version keep working when kinds or sizes are added
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<PatternMakerSettings>
        const styles = { ...SHEET_PATTERN_DEFAULTS }
        for (const kind of SHEET_PATTERN_KINDS) styles[kind] = { ...SHEET_PATTERN_DEFAULTS[kind], ...s.styles?.[kind] }
        return { ...current, ...s, styles, kind: SHEET_PATTERN_KINDS.includes(s.kind as SheetPatternKind) ? (s.kind as SheetPatternKind) : current.kind }
      }
    }
  )
)
