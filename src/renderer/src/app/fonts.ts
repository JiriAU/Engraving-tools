/**
 * The fonts text can be set in: the ones installed on the computer, and font
 * files the user added, which are kept in a file of their own in the user data
 * folder. Shared by every tool that turns text into outlines.
 */

import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { type TextFont, openFont } from '../core/text/font'
import { type AddedFont, type FontChoice, base64ToBytes, bytesToBase64, parseFontLibrary, serializeFontLibrary, sortFonts } from '../core/text/library'
import { platform } from '../platform'

export interface FontEntry extends FontChoice {
  source: 'installed' | 'added'
}

/** What Chromium's list of installed fonts gives for each font. */
interface LocalFont {
  family: string
  style: string
  fullName: string
  postscriptName: string
  blob(): Promise<Blob>
}

const queryLocalFonts = (window as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts

const local = new Map<string, LocalFont>()
const opened = new Map<string, Promise<TextFont>>()

interface FontStore {
  /** every font that can be chosen, in menu order */
  fonts: FontEntry[]
  added: AddedFont[]
  loaded: boolean
  /** why the installed fonts could not be listed, if they could not */
  installedError: string | null
  load(): Promise<void>
  /** keep a font file in the app; resolves to its entry */
  add(fileName: string, bytes: Uint8Array): Promise<FontEntry>
  remove(id: string): Promise<void>
  /** the font ready for setting text; rejects with a readable message when it is gone or broken */
  open(id: string): Promise<TextFont>
}

function entries(added: AddedFont[]): FontEntry[] {
  const mine: FontEntry[] = added.map((f) => ({ id: f.id, family: f.family, style: f.style, source: 'added' }))
  const installed: FontEntry[] = [...local.entries()].map(([id, f]) => ({ id, family: f.family, style: f.style, source: 'installed' }))
  // added fonts come first: they are the ones the user went looking for
  return [...sortFonts(mine), ...sortFonts(installed)]
}

let loading: Promise<void> | null = null

export const useFonts = create<FontStore>((set, get) => ({
  fonts: [],
  added: [],
  loaded: false,
  installedError: null,
  load() {
    loading ??= (async () => {
      let added: AddedFont[] = []
      try {
        added = parseFontLibrary(await platform.loadData('fonts'))
      } catch {
        added = []
      }
      let installedError: string | null = null
      if (!queryLocalFonts) {
        installedError = 'This browser cannot list installed fonts. Add a font file instead.'
      } else {
        try {
          for (const f of await queryLocalFonts.call(window)) local.set(`local:${f.postscriptName}`, f)
        } catch {
          installedError = 'The installed fonts could not be listed. Add a font file instead.'
        }
      }
      set({ added, fonts: entries(added), loaded: true, installedError })
    })()
    return loading
  },
  async add(fileName, bytes) {
    await get().load()
    const font = openFont(bytes)
    const id = `file:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const entry: AddedFont = { id, fileName, family: font.family, style: font.style, data: bytesToBase64(bytes) }
    // the same font added twice replaces the earlier copy
    const added = [...get().added.filter((f) => !(f.family === entry.family && f.style === entry.style)), entry]
    opened.set(id, Promise.resolve(font))
    set({ added, fonts: entries(added) })
    await platform.saveData('fonts', serializeFontLibrary(added))
    return { id, family: entry.family, style: entry.style, source: 'added' }
  },
  async remove(id) {
    const added = get().added.filter((f) => f.id !== id)
    opened.delete(id)
    set({ added, fonts: entries(added) })
    await platform.saveData('fonts', serializeFontLibrary(added))
  },
  open(id) {
    const ready = opened.get(id)
    if (ready) return ready
    const job = (async (): Promise<TextFont> => {
      await get().load()
      const mine = get().added.find((f) => f.id === id)
      if (mine) return openFont(base64ToBytes(mine.data))
      const installed = local.get(id)
      if (!installed) throw new Error('That font is no longer on this computer. Choose another.')
      const bytes = new Uint8Array(await (await installed.blob()).arrayBuffer())
      return openFont(bytes, { postscriptName: installed.postscriptName, style: installed.style })
    })()
    opened.set(id, job)
    // a failure is not kept, so the font can be tried again once it is back
    job.catch(() => opened.delete(id))
    return job
  }
}))

export interface ChosenFont {
  font: TextFont | null
  /** why there is no font, once that is known */
  error: string | null
  loading: boolean
}

/** The font with this id, opened in the background. An empty id means none is wanted. */
export function useChosenFont(id: string): ChosenFont {
  const open = useFonts((s) => s.open)
  const [state, setState] = useState<ChosenFont & { id: string }>({ id: '', font: null, error: null, loading: false })
  useEffect(() => {
    if (id === '') return
    let cancelled = false
    setState((s) => (s.id === id && s.font ? s : { id, font: null, error: null, loading: true }))
    open(id)
      .then((font) => !cancelled && setState({ id, font, error: null, loading: false }))
      .catch((e: unknown) => !cancelled && setState({ id, font: null, error: e instanceof Error ? e.message : String(e), loading: false }))
    return () => {
      cancelled = true
    }
  }, [id, open])
  if (id === '' || state.id !== id) return { font: null, error: null, loading: id !== '' }
  return { font: state.font, error: state.error, loading: state.loading }
}
