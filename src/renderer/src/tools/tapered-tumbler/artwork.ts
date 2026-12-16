import { create } from 'zustand'
import { collectImages, sourceRect } from '../../core/svg/document'
import { countPaths, flattenSvg } from '../../core/svg/flatten'
import { parseSvg } from '../../core/svg/parse'
import type { FlatDoc } from '../../core/svg/types'
import { bytesToDataUrl, clearDecoded, decodeImage, sniffImageType } from './images'
import { forgetSources } from './rasterClient'
import { useSettings } from './store'

export interface LoadedArtwork {
  name: string
  kind: 'svg' | 'image'
  doc: FlatDoc
  stats: { paths: number; images: number; segments: number }
}

interface ArtworkStore {
  artwork: LoadedArtwork | null
  error: string | null
  busy: boolean
  load(name: string, bytes: Uint8Array): Promise<void>
  clear(): void
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).replace(/^﻿/, '')
  return /<svg[\s>]/i.test(head) || /^\s*<\?xml/i.test(head) || /^\s*<!DOCTYPE svg/i.test(head)
}

async function read(name: string, bytes: Uint8Array): Promise<LoadedArtwork> {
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
    return { name, kind: 'image', doc, stats: { paths: 0, images: 1, segments: 0 } }
  }
  if (!looksLikeSvg(bytes)) {
    throw new Error('This file type is not supported. Use SVG, PNG or JPG.')
  }
  const text = new TextDecoder().decode(bytes).replace(/^﻿/, '')
  const doc = flattenSvg(parseSvg(text))
  for (const img of collectImages(doc.root)) await decodeImage(img.href)
  const stats = countPaths(doc.root)
  if (stats.paths === 0 && stats.images === 0) {
    throw new Error('Nothing in this SVG can be engraved. If it only contains text, convert the text to outlines first.')
  }
  return { name, kind: 'svg', doc, stats }
}

export const useArtwork = create<ArtworkStore>((set) => ({
  artwork: null,
  error: null,
  busy: false,
  async load(name, bytes) {
    set({ busy: true, error: null })
    try {
      clearDecoded()
      forgetSources()
      const artwork = await read(name, bytes)
      set({ artwork, busy: false })
      // Keep a logo's proportions the same as the artwork's.
      const s = useSettings.getState()
      if (s.logo.lockAspect) {
        const src = sourceRect(artwork.doc, s.artworkBox)
        if (src.width > 0 && src.height > 0) {
          s.patchLogo({ height: +((s.logo.width * src.height) / src.width).toFixed(3) })
        }
      }
    } catch (e) {
      set({ artwork: null, busy: false, error: e instanceof Error ? e.message : String(e) })
    }
  },
  clear() {
    clearDecoded()
    forgetSources()
    set({ artwork: null, error: null })
  }
}))

/** Width divided by height of the loaded artwork, or null when nothing is loaded. */
export function artworkAspect(artwork: LoadedArtwork | null, box: 'artboard' | 'content'): number | null {
  if (!artwork) return null
  const src = sourceRect(artwork.doc, box)
  return src.width > 0 && src.height > 0 ? src.width / src.height : null
}
