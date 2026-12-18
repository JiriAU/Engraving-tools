/**
 * File and settings access. Inside the desktop app this goes through native
 * dialogs; in a browser it falls back to a file picker, a download and
 * localStorage, so the same interface can be hosted as a web page.
 */

import {
  type DataFile,
  type DesktopApi,
  type OpenFileOptions,
  type OpenedFile,
  type OpenedProject,
  PROJECT_EXTENSION,
  type SaveFileOptions,
  type SaveProjectOptions,
  type SavedProject
} from '../../../shared/api'

const PRESETS_KEY = 'engraving-tools:tumbler-presets'
const DATA_PREFIX = 'engraving-tools:data:'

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

function download(name: string, data: string | Uint8Array): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart]))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const web: DesktopApi = {
  async openFile(options: OpenFileOptions): Promise<OpenedFile | null> {
    return (await pick(options, false))[0] ?? null
  },
  openFiles(options: OpenFileOptions): Promise<OpenedFile[]> {
    return pick(options, true)
  },
  async saveFile(options: SaveFileOptions): Promise<string | null> {
    download(options.defaultName, options.data)
    return options.defaultName
  },
  async loadPresets(): Promise<string | null> {
    return localStorage.getItem(PRESETS_KEY)
  },
  async savePresets(json: string): Promise<void> {
    localStorage.setItem(PRESETS_KEY, json)
  },
  // A browser gives a page no lasting hold on a file: a project is opened with the file picker
  // and saved as a download, and there is no list of recent ones.
  async openProject(): Promise<OpenedProject | null> {
    const file = (await pick({ filters: [{ name: 'Project', extensions: [PROJECT_EXTENSION] }] }, false))[0]
    return file ? { path: null, name: file.name, text: new TextDecoder().decode(file.bytes) } : null
  },
  async openRecentProject(): Promise<OpenedProject> {
    throw new Error('Recent projects are only kept by the desktop app.')
  },
  async saveProject(options: SaveProjectOptions): Promise<SavedProject | null> {
    download(options.defaultName, options.text)
    return { path: null, name: options.defaultName }
  },
  async recentProjects() {
    return []
  },
  async clearRecentProjects(): Promise<void> {},
  async setUnsaved(): Promise<void> {},
  onCloseRequest() {
    return () => {}
  },
  async loadData(file: DataFile): Promise<string | null> {
    return localStorage.getItem(DATA_PREFIX + file)
  },
  async saveData(file: DataFile, json: string): Promise<void> {
    localStorage.setItem(DATA_PREFIX + file, json)
  }
}

export const platform: DesktopApi = window.desktop ?? web
export const isDesktop = window.desktop !== undefined

/** What went wrong, without the wrapping the desktop bridge puts around a message. */
export function errorText(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  return text.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
}
