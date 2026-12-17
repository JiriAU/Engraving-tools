/** The small bridge between the window and the desktop shell. */

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenFileOptions {
  title?: string
  filters: FileFilter[]
}

export interface OpenedFile {
  name: string
  bytes: Uint8Array
}

export interface SaveFileOptions {
  title?: string
  defaultName: string
  filters: FileFilter[]
  data: string | Uint8Array
}

export interface DesktopApi {
  openFile(options: OpenFileOptions): Promise<OpenedFile | null>
  /** Like openFile, but any number of files can be picked. Empty when the dialog was cancelled. */
  openFiles(options: OpenFileOptions): Promise<OpenedFile[]>
  /** Resolves to the saved file's name, or null when the dialog was cancelled. */
  saveFile(options: SaveFileOptions): Promise<string | null>
  loadPresets(): Promise<string | null>
  savePresets(json: string): Promise<void>
}

export const IPC = {
  openFile: 'file:open',
  openFiles: 'file:openMany',
  saveFile: 'file:save',
  loadPresets: 'presets:load',
  savePresets: 'presets:save'
} as const
