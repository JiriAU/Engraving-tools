import { create } from 'zustand'
import { platform } from '../../platform'
import type { ProfileState } from './store'

export interface TumblerPreset {
  id: string
  name: string
  profile: ProfileState
}

interface PresetStore {
  presets: TumblerPreset[]
  loaded: boolean
  load(): Promise<void>
  save(name: string, profile: ProfileState): Promise<void>
  remove(id: string): Promise<void>
}

function isPreset(v: unknown): v is TumblerPreset {
  const p = v as TumblerPreset
  return !!p && typeof p.id === 'string' && typeof p.name === 'string' && !!p.profile && Array.isArray(p.profile.rows)
}

async function persist(presets: TumblerPreset[]): Promise<void> {
  await platform.savePresets(JSON.stringify({ version: 1, presets }, null, 2))
}

export const usePresets = create<PresetStore>((set, get) => ({
  presets: [],
  loaded: false,
  async load() {
    if (get().loaded) return
    let presets: TumblerPreset[] = []
    try {
      const text = await platform.loadPresets()
      if (text) {
        const parsed = JSON.parse(text) as { presets?: unknown[] }
        presets = (parsed.presets ?? []).filter(isPreset)
      }
    } catch {
      presets = []
    }
    set({ presets, loaded: true })
  },
  async save(name, profile) {
    const clean = name.trim()
    if (!clean) return
    const existing = get().presets.find((p) => p.name.toLowerCase() === clean.toLowerCase())
    const copy: ProfileState = { ...profile, rows: profile.rows.map((r) => ({ ...r })), zones: profile.zones.map((z) => ({ ...z })) }
    const presets = existing
      ? get().presets.map((p) => (p.id === existing.id ? { ...p, name: clean, profile: copy } : p))
      : [...get().presets, { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: clean, profile: copy }]
    presets.sort((a, b) => a.name.localeCompare(b.name))
    set({ presets })
    await persist(presets)
  },
  async remove(id) {
    const presets = get().presets.filter((p) => p.id !== id)
    set({ presets })
    await persist(presets)
  }
}))
