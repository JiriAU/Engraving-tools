import { create } from 'zustand'
import { collectImages, sourceRect } from '../../core/svg/document'
import { countPaths, flattenSvg } from '../../core/svg/flatten'
import { parseSvg } from '../../core/svg/parse'
import type { FlatDoc } from '../../core/svg/types'
import { bytesToDataUrl, decodeImage, pruneDecoded, sniffImageType } from './images'
import { forgetSources } from './rasterClient'
import { useSettings } from './store'

export interface LoadedArtwork {
  /** stays the same for as long as the file is loaded */
  id: string
  name: string
  kind: 'svg' | 'image'
  /** the file as it was opened, so that a project can carry it */
  bytes: Uint8Array
  doc: FlatDoc
  stats: { paths: number; images: number; segments: number }
  /** pattern: size of this shape relative to the others */
  scale: number
}

export interface ArtworkFile {
  name: string
  bytes: Uint8Array
}

interface ArtworkStore {
  /** every loaded file. A pattern uses all of them as its shapes; the other design types use the first. */
  items: LoadedArtwork[]
  /** the first loaded file, or null */
  artwork: LoadedArtwork | null
  error: string | null
  busy: boolean
  /** Load one file in place of everything loaded so far. */
  load(name: string, bytes: Uint8Array): Promise<void>
  /** Add files to the ones already loaded. */
  add(files: ArtworkFile[]): Promise<void>
  remove(id: string): void
  setScale(id: string, scale: number): void
  clear(): void
  /**
   * Put the files of a saved project in place of everything loaded, each at its saved size.
   * `whenRead` runs once the files are read, just before they are shown: the place to set the
   * settings that go with them, so that the two change together.
   * Resolves to what could not be read, as sentences for the user.
   */
  restore(files: (ArtworkFile & { scale: number })[], whenRead?: () => void): Promise<string[]>
}

let nextId = 1

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).replace(/^\uFEFF/, '')
  return /<svg[\s>]/i.test(head) || /^\s*<\?xml/i.test(head) || /^\s*<!DOCTYPE svg/i.test(head)
}

async function read(name: string, bytes: Uint8Array): Promise<LoadedArtwork> {
  const id = `art-${nextId++}`
  const imageType = sniffImageType(bytes)
  if (imageType) {
    const href = await bytesToDataUrl(bytes, imageType)
    const img = await decodeImage(href)
    const doc: FlatDoc = {
      artboard: { x: 0, y: 0, width: img.width, height: img.height },
      physicalMm: null,
      root: {
        type: 'group',
        children: [{ type: 'image', href, matrix: [img.width, 0, 0, img.height, 0, 0], opacity: 1 }]
      },
      diagnostics: []
    }
    return { id, name, kind: 'image', bytes, doc, stats: { paths: 0, images: 1, segments: 0 }, scale: 1 }
  }
  if (!looksLikeSvg(bytes)) {
    throw new Error('This file type is not supported. Use SVG, PNG or JPG.')
  }
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')
  const doc = flattenSvg(parseSvg(text))
  for (const img of collectImages(doc.root)) await decodeImage(img.href)
  const stats = countPaths(doc.root)
  if (stats.paths === 0 && stats.images === 0) {
    throw new Error('Nothing in this SVG can be engraved. If it only contains text, convert the text to outlines first.')
  }
  return { id, name, kind: 'svg', bytes, doc, stats, scale: 1 }
}

/** Keep the pixels of the images still in use, here and in the image worker. */
function releaseUnused(items: LoadedArtwork[]): void {
  const keep = new Set<string>()
  for (const item of items) for (const img of collectImages(item.doc.root)) keep.add(img.href)
  pruneDecoded(keep)
  forgetSources()
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export const useArtwork = create<ArtworkStore>((set, get) => {
  const setItems = (items: LoadedArtwork[]): void => {
    releaseUnused(items)
    set({ items, artwork: items[0] ?? null })
  }
  return {
    items: [],
    artwork: null,
    error: null,
    busy: false,
    async load(name, bytes) {
      set({ busy: true, error: null })
      try {
        const artwork = await read(name, bytes)
        setItems([artwork])
        set({ busy: false })
        // Keep a logo's proportions the same as the artwork's.
        const s = useSettings.getState()
        if (s.logo.lockAspect) {
          const src = sourceRect(artwork.doc, s.artworkBox)
          if (src.width > 0 && src.height > 0) {
            s.patchLogo({ height: +((s.logo.width * src.height) / src.width).toFixed(3) })
          }
        }
      } catch (e) {
        // what was loaded before stays
        releaseUnused(get().items)
        set({ busy: false, error: message(e) })
      }
    },
    async add(files) {
      if (files.length === 0) return
      set({ busy: true, error: null })
      const added: LoadedArtwork[] = []
      const failed: string[] = []
      for (const file of files) {
        try {
          added.push(await read(file.name, file.bytes))
        } catch (e) {
          failed.push(`${file.name}: ${message(e)}`)
        }
      }
      setItems([...get().items, ...added])
      set({ busy: false, error: failed.length > 0 ? failed.join(' ') : null })
    },
    remove(id) {
      setItems(get().items.filter((item) => item.id !== id))
      set({ error: null })
    },
    setScale(id, scale) {
      set((state) => {
        const items = state.items.map((item) => (item.id === id ? { ...item, scale } : item))
        return { items, artwork: items[0] ?? null }
      })
    },
    clear() {
      setItems([])
      set({ error: null })
    },
    async restore(files, whenRead) {
      set({ busy: true, error: null })
      const loaded: LoadedArtwork[] = []
      const failed: string[] = []
      for (const file of files) {
        try {
          loaded.push({ ...(await read(file.name, file.bytes)), scale: file.scale })
        } catch (e) {
          failed.push(`${file.name} could not be opened: ${message(e)}`)
        }
      }
      whenRead?.()
      setItems(loaded)
      set({ busy: false })
      return failed
    }
  }
})

/** Width divided by height of the loaded artwork, or null when nothing is loaded. */
export function artworkAspect(artwork: LoadedArtwork | null, box: 'artboard' | 'content'): number | null {
  if (!artwork) return null
  const src = sourceRect(artwork.doc, box)
  return src.width > 0 && src.height > 0 ? src.width / src.height : null
}
