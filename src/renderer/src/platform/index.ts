/**
 * File and settings access. Inside the desktop app this goes through native
 * dialogs; in a browser it falls back to a file picker, a download and
 * localStorage, so the same interface can be hosted as a web page.
 */

import type { DesktopApi, OpenFileOptions, OpenedFile, SaveFileOptions } from '../../../shared/api'

const PRESETS_KEY = 'engraving-tools:tumbler-presets'

/** The browser's own file picker. */
function pick(options: OpenFileOptions, multiple: boolean): Promise<OpenedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    input.accept = options.filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',')
    input.onchange = async () => {
      const files = [...(input.files ?? [])]
      resolve(await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))))
    }
    input.oncancel = () => resolve([])
    input.click()
  })
}

const web: DesktopApi = {
  async openFile(options: OpenFileOptions): Promise<OpenedFile | null> {
    return (await pick(options, false))[0] ?? null
  },
  openFiles(options: OpenFileOptions): Promise<OpenedFile[]> {
    return pick(options, true)
  },
  async saveFile(options: SaveFileOptions): Promise<string | null> {
    const blob = new Blob([options.data as BlobPart])
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = options.defaultName
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return options.defaultName
  },
  async loadPresets(): Promise<string | null> {
    return localStorage.getItem(PRESETS_KEY)
  },
  async savePresets(json: string): Promise<void> {
    localStorage.setItem(PRESETS_KEY, json)
  }
}

export const platform: DesktopApi = window.desktop ?? web
export const isDesktop = window.desktop !== undefined
