/** Hinges that bent well, kept in a file of their own in the user data folder, as the measured materials are. */

import { create } from 'zustand'
import { type HingeRecord, parseHinges, serializeHinges, upsertHinge } from '../../core/hinge/hinge'
import { platform } from '../../platform'

interface KeptHinges {
  hinges: HingeRecord[]
  loaded: boolean
  load(): Promise<void>
  /** keep a hinge, or replace the one for the same material and pattern */
  keep(entry: Omit<HingeRecord, 'id'>): Promise<void>
  remove(id: string): Promise<void>
}

export const useKeptHinges = create<KeptHinges>((set, get) => ({
  hinges: [],
  loaded: false,
  async load() {
    if (get().loaded) return
    let text: string | null = null
    try {
      text = await platform.loadData('hinges')
    } catch {
      text = null
    }
    set({ hinges: parseHinges(text), loaded: true })
  },
  async keep(entry) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const hinges = upsertHinge(get().hinges, entry, id)
    set({ hinges })
    await platform.saveData('hinges', serializeHinges(hinges))
  },
  async remove(id) {
    const hinges = get().hinges.filter((h) => h.id !== id)
    set({ hinges })
    await platform.saveData('hinges', serializeHinges(hinges))
  }
}))
