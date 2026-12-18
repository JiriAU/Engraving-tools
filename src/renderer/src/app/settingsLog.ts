/** The settings log, shared by every tool. Kept in a file of its own in the user data folder. */

import { create } from 'zustand'
import { type LogDraft, type LogEntry, mergeLogs, parseLog, saveEntry, serializeLog } from '../core/settingsLog'
import { platform } from '../platform'

interface LogStore {
  entries: LogEntry[]
  loaded: boolean
  load(): Promise<void>
  /** add (id null) or change an entry; resolves to its id */
  save(id: string | null, draft: LogDraft): Promise<string>
  remove(id: string): Promise<void>
  /** merge the text of an exported log; null when it holds no entries */
  importText(text: string): Promise<{ added: number; updated: number } | null>
}

async function persist(entries: LogEntry[]): Promise<void> {
  await platform.saveData('settings-log', serializeLog(entries))
}

export const useSettingsLog = create<LogStore>((set, get) => ({
  entries: [],
  loaded: false,
  async load() {
    if (get().loaded) return
    let text: string | null = null
    try {
      text = await platform.loadData('settings-log')
    } catch {
      text = null
    }
    set({ entries: parseLog(text), loaded: true })
  },
  async save(id, draft) {
    const newId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const entries = saveEntry(get().entries, id, draft, newId, new Date().toISOString())
    set({ entries })
    await persist(entries)
    return id && entries.some((e) => e.id === id) ? id : newId
  },
  async remove(id) {
    const entries = get().entries.filter((e) => e.id !== id)
    set({ entries })
    await persist(entries)
  },
  async importText(text) {
    const theirs = parseLog(text)
    if (theirs.length === 0) return null
    const merged = mergeLogs(get().entries, theirs)
    set({ entries: merged.entries })
    await persist(merged.entries)
    return { added: merged.added, updated: merged.updated }
  }
}))
