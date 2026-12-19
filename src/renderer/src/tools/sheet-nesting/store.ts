import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { NestTurns } from '../../core/nest/nest'
import type { Region } from '../../core/shape/region'
import type { FlatGroup } from '../../core/svg/types'

export interface NestSettings {
  /** an xTool S1's bed, as the crate maker starts with */
  width: number
  height: number
  margin: number
  gap: number
  turns: NestTurns
  inHoles: boolean
  /** each separate piece in a file is a part of its own */
  separate: boolean
}

export const NEST_SETTINGS: NestSettings = { width: 498, height: 319, margin: 5, gap: 2, turns: 'quarter', inHoles: true, separate: true }

export const useNestSettings = create<NestSettings & { patch(p: Partial<NestSettings>): void }>()(
  persist(
    (set) => ({
      ...NEST_SETTINGS,
      patch: (p) => set(p)
    }),
    { name: 'engraving-tools:sheet-nesting', version: 1 }
  )
)

export interface LoadedPart {
  id: string
  name: string
  outline: Region
  art: FlatGroup
  count: number
}

/** The parts opened. Not saved: they are opened again from their files when needed. */
export const useNestParts = create<{
  parts: LoadedPart[]
  add(parts: Omit<LoadedPart, 'id' | 'count'>[]): void
  setCount(id: string, count: number): void
  remove(id: string): void
  clear(): void
}>((set) => ({
  parts: [],
  add: (parts) =>
    set((s) => ({
      parts: [...s.parts, ...parts.map((p) => ({ ...p, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, count: 1 }))]
    })),
  setCount: (id, count) => set((s) => ({ parts: s.parts.map((p) => (p.id === id ? { ...p, count } : p)) })),
  remove: (id) => set((s) => ({ parts: s.parts.filter((p) => p.id !== id) })),
  clear: () => set({ parts: [] })
}))
