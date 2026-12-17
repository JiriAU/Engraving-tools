import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/api'

// Channel names are repeated here because a sandboxed preload cannot import local modules at runtime.
const api: DesktopApi = {
  openFile: (options) => ipcRenderer.invoke('file:open', options),
  openFiles: (options) => ipcRenderer.invoke('file:openMany', options),
  saveFile: (options) => ipcRenderer.invoke('file:save', options),
  loadPresets: () => ipcRenderer.invoke('presets:load'),
  savePresets: (json) => ipcRenderer.invoke('presets:save', json)
}

contextBridge.exposeInMainWorld('desktop', api)
