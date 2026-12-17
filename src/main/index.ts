import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import icon from '../../resources/icon.png?asset'
import { type FileFilter, IPC, type OpenFileOptions, type OpenedFile, type SaveFileOptions } from '../shared/api'

const MAX_OPEN_BYTES = 200 * 1024 * 1024

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: 'Engraving Tools',
    icon,
    backgroundColor: '#0f1114',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  win.once('ready-to-show', () => win.show())

  // The app never navigates away; links open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    // a reload of the app itself is fine; anything else (a dropped file, a link) is not
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function cleanFilters(filters: unknown): FileFilter[] {
  if (!Array.isArray(filters)) return []
  return filters
    .filter((f): f is FileFilter => !!f && typeof f.name === 'string' && Array.isArray(f.extensions))
    .map((f) => ({ name: f.name, extensions: f.extensions.filter((e) => typeof e === 'string' && /^[\w*]+$/.test(e)) }))
}

function presetsPath(): string {
  return join(app.getPath('userData'), 'tumbler-presets.json')
}

function registerIpc(): void {
  ipcMain.handle(IPC.openFile, async (event, options: OpenFileOptions): Promise<OpenedFile | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: typeof options?.title === 'string' ? options.title : 'Open',
      properties: ['openFile'],
      filters: cleanFilters(options?.filters)
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const path = result.filePaths[0]
    const bytes = await readFile(path)
    if (bytes.byteLength > MAX_OPEN_BYTES) throw new Error('That file is too large to open.')
    return { name: basename(path), bytes: new Uint8Array(bytes) }
  })

  ipcMain.handle(IPC.openFiles, async (event, options: OpenFileOptions): Promise<OpenedFile[]> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return []
    const result = await dialog.showOpenDialog(win, {
      title: typeof options?.title === 'string' ? options.title : 'Open',
      properties: ['openFile', 'multiSelections'],
      filters: cleanFilters(options?.filters)
    })
    if (result.canceled) return []
    const files: OpenedFile[] = []
    for (const path of result.filePaths) {
      const bytes = await readFile(path)
      if (bytes.byteLength > MAX_OPEN_BYTES) throw new Error(`${basename(path)} is too large to open.`)
      files.push({ name: basename(path), bytes: new Uint8Array(bytes) })
    }
    return files
  })

  ipcMain.handle(IPC.saveFile, async (event, options: SaveFileOptions): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const data = options?.data
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new Error('Nothing to save.')
    const result = await dialog.showSaveDialog(win, {
      title: typeof options.title === 'string' ? options.title : 'Save',
      defaultPath: basename(String(options.defaultName ?? 'export')),
      filters: cleanFilters(options.filters)
    })
    if (result.canceled || !result.filePath) return null
    await writeFile(result.filePath, data)
    return basename(result.filePath)
  })

  ipcMain.handle(IPC.loadPresets, async (): Promise<string | null> => {
    try {
      return await readFile(presetsPath(), 'utf8')
    } catch {
      return null
    }
  })

  ipcMain.handle(IPC.savePresets, async (_event, json: string): Promise<void> => {
    if (typeof json !== 'string' || json.length > 5_000_000) throw new Error('Presets could not be saved.')
    JSON.parse(json)
    await mkdir(dirname(presetsPath()), { recursive: true })
    await writeFile(presetsPath(), json, 'utf8')
  })
}

void app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
