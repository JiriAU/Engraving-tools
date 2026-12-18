/** The measured materials, shared by every tool that cuts. Kept in a file of its own in the user data folder. */

import { create } from 'zustand'
import { type Material, parseMaterials, serializeMaterials, upsertMaterial } from '../core/materials'
import { platform } from '../platform'

interface MaterialStore {
  materials: Material[]
  loaded: boolean
  load(): Promise<void>
  /** add a measurement, or replace the one for the same material and thickness */
  save(entry: Omit<Material, 'id'>): Promise<void>
  remove(id: string): Promise<void>
}

export const useMaterials = create<MaterialStore>((set, get) => ({
  materials: [],
  loaded: false,
  async load() {
    if (get().loaded) return
    let text: string | null = null
    try {
      text = await platform.loadData('materials')
    } catch {
      text = null
    }
    set({ materials: parseMaterials(text), loaded: true })
  },
  async save(entry) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const materials = upsertMaterial(get().materials, entry, id)
    set({ materials })
    await platform.saveData('materials', serializeMaterials(materials))
  },
  async remove(id) {
    const materials = get().materials.filter((m) => m.id !== id)
    set({ materials })
    await platform.saveData('materials', serializeMaterials(materials))
  }
}))
