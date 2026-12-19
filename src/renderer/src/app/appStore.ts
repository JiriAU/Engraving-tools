import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { type BarChoices, cleanChoices } from './toolList'

export type PanelSide = 'left' | 'right'

export interface PanelState {
  open: boolean
  /** width while open, in pixels */
  width: number
}

/** A side panel is never narrower or wider than this while it is open. */
export const PANEL_MIN = 300
export const PANEL_MAX = 620

const PANEL_DEFAULTS: Record<PanelSide, PanelState> = {
  left: { open: true, width: 364 },
  right: { open: true, width: 344 }
}

interface AppStore {
  /** the tool on screen */
  toolId: string
  panels: Record<PanelSide, PanelState>
  /** sections of the side panels that were opened or closed by hand, by their id */
  sections: Record<string, boolean>
  /** look for a newer version of the app when it starts */
  checkOnStart: boolean
  /** the tool bar: pinned and hidden tools, folded groups */
  bar: BarChoices
  /** Keep a tool at the top of the bar, or put it back in its group. */
  setPinned(id: string, pinned: boolean): void
  /** Leave a tool out of the bar, or show it again. */
  setHidden(id: string, hidden: boolean): void
  setFolded(groupId: string, folded: boolean): void
  setCheckOnStart(on: boolean): void
  setTool(id: string): void
  setPanel(side: PanelSide, patch: Partial<PanelState>): void
  togglePanel(side: PanelSide): void
  setSection(id: string, open: boolean): void
  /** Both panels open at their first width, every section as it started. */
  resetLayout(): void
}

function clampWidth(width: number): number {
  return Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, width)))
}

function cleanPanel(saved: unknown, fallback: PanelState): PanelState {
  const p = (saved ?? {}) as Partial<PanelState>
  return {
    open: typeof p.open === 'boolean' ? p.open : fallback.open,
    width: typeof p.width === 'number' && Number.isFinite(p.width) ? clampWidth(p.width) : fallback.width
  }
}

/**
 * How the window is arranged. This belongs to the app, not to a project: it is
 * kept from one run to the next and opening a project does not change it.
 */
export const useApp = create<AppStore>()(
  persist(
    (set) => ({
      toolId: '',
      panels: PANEL_DEFAULTS,
      sections: {},
      checkOnStart: true,
      bar: { pinned: [], hidden: [], folded: [] },
      setPinned: (id, pinned) => set((s) => ({ bar: { ...s.bar, pinned: pinned ? [...s.bar.pinned.filter((x) => x !== id), id] : s.bar.pinned.filter((x) => x !== id) } })),
      setHidden: (id, hidden) => set((s) => ({ bar: { ...s.bar, hidden: hidden ? [...s.bar.hidden.filter((x) => x !== id), id] : s.bar.hidden.filter((x) => x !== id) } })),
      setFolded: (groupId, folded) => set((s) => ({ bar: { ...s.bar, folded: folded ? [...s.bar.folded.filter((x) => x !== groupId), groupId] : s.bar.folded.filter((x) => x !== groupId) } })),
      setCheckOnStart: (checkOnStart) => set({ checkOnStart }),
      setTool: (toolId) => set({ toolId }),
      setPanel: (side, patch) =>
        set((s) => {
          const next = { ...s.panels[side], ...patch }
          return { panels: { ...s.panels, [side]: { open: next.open, width: clampWidth(next.width) } } }
        }),
      togglePanel: (side) => set((s) => ({ panels: { ...s.panels, [side]: { ...s.panels[side], open: !s.panels[side].open } } })),
      setSection: (id, open) => set((s) => ({ sections: { ...s.sections, [id]: open } })),
      resetLayout: () => set({ panels: PANEL_DEFAULTS, sections: {} })
    }),
    {
      name: 'engraving-tools:app',
      version: 1,
      // The version stays 1 although checkOnStart and bar were added later: an app from before it simply
      // does not know it, and a newer number would make that app throw the saved layout away.
      partialize: (s) => ({ toolId: s.toolId, panels: s.panels, sections: s.sections, checkOnStart: s.checkOnStart, bar: s.bar }),
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<AppStore>
        const sections: Record<string, boolean> = {}
        for (const [id, open] of Object.entries(s.sections ?? {})) if (typeof open === 'boolean') sections[id] = open
        return {
          ...current,
          toolId: typeof s.toolId === 'string' ? s.toolId : current.toolId,
          panels: {
            left: cleanPanel(s.panels?.left, PANEL_DEFAULTS.left),
            right: cleanPanel(s.panels?.right, PANEL_DEFAULTS.right)
          },
          sections,
          checkOnStart: typeof s.checkOnStart === 'boolean' ? s.checkOnStart : current.checkOnStart,
          bar: cleanChoices(s.bar)
        }
      }
    }
  )
)
