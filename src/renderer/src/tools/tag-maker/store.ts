import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BedPreset } from '../../core/jig/layout'
import { TAG_DEFAULTS, type TagDesign, type TagLine } from '../../core/tags/tag'
import { type TagAsset, type TagTemplate, normalizeAsset, normalizeDesign, parseTemplates, serializeTemplates, upsertTemplate } from '../../core/tags/templates'
import { platform } from '../../platform'

export interface TagMakerSettings {
  design: TagDesign
  fontId: string
  /** the font's name as last seen, shown when the font itself has gone */
  fontLabel: string
  logo: TagAsset | null
  /** the user's own outline, for the shape "my own outline" */
  outline: TagAsset | null
  /** one tag per line: name, second line and number */
  list: string
  /** how many tags to make when there is no list */
  count: number
  sheetPreset: BedPreset
  sheetW: number
  sheetH: number
  sheetMargin: number
  sheetGap: number
  view: 'tag' | 'sheet'
  /** the tag on show, from 0 */
  shown: number
  /** the sheet on show, from 0 */
  sheetShown: number
  /** name of the saved design this one came from or was saved as; the saved files are named after it */
  designName: string
}

export const TAG_MAKER_DEFAULTS: TagMakerSettings = {
  design: TAG_DEFAULTS,
  fontId: '',
  fontLabel: '',
  logo: null,
  outline: null,
  list: '',
  count: 10,
  sheetPreset: 'custom',
  sheetW: 300,
  sheetH: 200,
  sheetMargin: 5,
  sheetGap: 2,
  view: 'tag',
  shown: 0,
  sheetShown: 0,
  designName: ''
}

interface TagMakerStore extends TagMakerSettings {
  patch(p: Partial<TagMakerSettings>): void
  patchDesign(p: Partial<TagDesign>): void
  patchShape(p: Partial<TagDesign['shape']>): void
  patchLine(index: number, p: Partial<TagLine>): void
  patchQr(p: Partial<TagDesign['qr']>): void
  patchLogo(p: Partial<TagDesign['logo']>): void
  /** take over a saved design; the list and the sheet stay as they are */
  apply(t: TagTemplate): void
}

export const useTagMaker = create<TagMakerStore>()(
  persist(
    (set) => ({
      ...TAG_MAKER_DEFAULTS,
      patch: (p) => set(p),
      patchDesign: (p) => set((s) => ({ design: { ...s.design, ...p } })),
      patchShape: (p) => set((s) => ({ design: { ...s.design, shape: { ...s.design.shape, ...p } } })),
      patchLine: (index, p) => set((s) => ({ design: { ...s.design, lines: s.design.lines.map((l, i) => (i === index ? { ...l, ...p } : l)) } })),
      patchQr: (p) => set((s) => ({ design: { ...s.design, qr: { ...s.design.qr, ...p } } })),
      patchLogo: (p) => set((s) => ({ design: { ...s.design, logo: { ...s.design.logo, ...p } } })),
      apply: (t) => set({ design: t.design, fontId: t.fontId, fontLabel: t.fontLabel, logo: t.logo, outline: t.outline, designName: t.name, shown: 0, sheetShown: 0 })
    }),
    {
      name: 'engraving-tools:tag-maker',
      version: 1,
      // settings saved by an older version may lack parts of the design
      merge: (saved, current) => {
        const s = (typeof saved === 'object' && saved !== null ? saved : {}) as Partial<TagMakerSettings>
        return { ...current, ...s, design: normalizeDesign(s.design), logo: normalizeAsset(s.logo), outline: normalizeAsset(s.outline) }
      }
    }
  )
)

interface TemplateStore {
  templates: TagTemplate[]
  loaded: boolean
  load(): Promise<void>
  /** keep the design under a name, replacing a saved design of the same name */
  save(entry: Omit<TagTemplate, 'id'>): Promise<void>
  remove(id: string): Promise<void>
}

/** The saved designs, kept in a file of their own in the user data folder. */
export const useTagTemplates = create<TemplateStore>((set, get) => ({
  templates: [],
  loaded: false,
  async load() {
    if (get().loaded) return
    let text: string | null = null
    try {
      text = await platform.loadData('tag-templates')
    } catch {
      text = null
    }
    set({ templates: parseTemplates(text), loaded: true })
  },
  async save(entry) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const templates = upsertTemplate(get().templates, entry, id)
    set({ templates })
    await platform.saveData('tag-templates', serializeTemplates(templates))
  },
  async remove(id) {
    const templates = get().templates.filter((t) => t.id !== id)
    set({ templates })
    await platform.saveData('tag-templates', serializeTemplates(templates))
  }
}))
