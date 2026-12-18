import { BrowserWindow, app, ipcMain, shell } from 'electron'
import type { AppUpdater, CancellationToken, UpdateInfo } from 'electron-updater'
import { appendFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '../shared/api'
import {
  RELEASES_PAGE,
  type UpdateEvent,
  type UpdateMode,
  type UpdateOffer,
  type UpdateOutcome,
  type UpdateProblem,
  type UpdateState,
  type UpdateStatus,
  classifyUpdateError,
  mayCheck,
  reduceUpdate,
  releaseNotes
} from '../shared/updates'

/**
 * App updates, from the Releases of the GitHub repository.
 *
 * Nothing here downloads or installs by itself: the window asks for each step. The updater
 * library is loaded only when it is first needed and inside a try, so that a problem with it
 * can never stop the app from starting; a copy that cannot start could not be repaired by an update.
 */

/** What this module needs to know about the windows. */
export interface UpdateHost {
  /** True while a window holds work that closing would lose. */
  hasUnsaved(): boolean
}

interface Loaded {
  updater: AppUpdater
  newToken(): CancellationToken
}

const MAX_LOG_BYTES = 256 * 1024

let host: UpdateHost = { hasUnsaved: () => false }
let mode: UpdateMode = 'dev'
let state: UpdateState = { kind: 'idle' }
let outcome: UpdateOutcome | null = null
let quitting = false
let installFailed = false
let loading: Promise<Loaded | null> | null = null
let lib: Loaded | null = null
let downloading: CancellationToken | null = null

function logPath(): string {
  return join(app.getPath('userData'), 'update.log')
}

/** A restart-to-update leaves this behind, so the next start can say how it went. */
function markerPath(): string {
  return join(app.getPath('userData'), 'update-pending.json')
}

function log(level: string, message: unknown): void {
  const text = message instanceof Error ? (message.stack ?? message.message) : String(message)
  try {
    // written at once: the lines just before the app quits for an update are the ones that matter
    appendFileSync(logPath(), `${new Date().toISOString()} ${level} ${text}\n`, 'utf8')
  } catch {
    // a log that cannot be written must not get in the way
  }
}

function findMode(): UpdateMode {
  if (!app.isPackaged) return 'dev'
  // the portable exe unpacks itself to a temporary folder on every start: there is nothing lasting to update
  if (process.env['PORTABLE_EXECUTABLE_FILE']) return 'portable'
  return existsSync(join(process.resourcesPath, 'app-update.yml')) ? 'installed' : 'broken'
}

/** Installed for everyone who uses the computer: Windows asks for permission before changing it. */
function asksPermission(): boolean {
  if (process.platform !== 'win32' || mode !== 'installed') return false
  const exe = process.execPath.toLowerCase()
  return ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432'].some((key) => {
    const folder = process.env[key]
    return !!folder && exe.startsWith(`${folder.toLowerCase()}\\`)
  })
}

function status(): UpdateStatus {
  return { version: app.getVersion(), mode, state, asksPermission: asksPermission(), outcome }
}

function broadcast(): void {
  // how the last restart went is told once, to the page that asks; see the status handler
  const message: UpdateStatus = { ...status(), outcome: null }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.updateChanged, message)
  }
}

function dispatch(event: UpdateEvent): void {
  const next = reduceUpdate(state, event)
  if (next === state) return
  state = next
  broadcast()
}

function readOutcome(): UpdateOutcome | null {
  try {
    const marker = JSON.parse(readFileSync(markerPath(), 'utf8')) as { from?: unknown; to?: unknown } | null
    rmSync(markerPath(), { force: true })
    if (typeof marker?.to !== 'string') return null
    if (app.getVersion() === marker.to) return { kind: 'updated', version: marker.to }
    // anything else than the version it started from means something else was installed since
    return app.getVersion() === marker.from ? { kind: 'missed', version: marker.to } : null
  } catch {
    return null
  }
}

function load(): Promise<Loaded | null> {
  loading ??= (async (): Promise<Loaded | null> => {
    try {
      const mod = await import('electron-updater')
      // loaded as a CommonJS package, its parts may sit under `default`
      const pack = mod.default ?? mod
      const updater = pack.autoUpdater
      updater.autoDownload = false
      updater.autoInstallOnAppQuit = false
      updater.allowDowngrade = false
      updater.allowPrerelease = false
      // someone who skipped versions sees the notes of all of them
      updater.fullChangelog = true
      updater.logger = {
        info: (m?: unknown) => log('info', m),
        warn: (m?: unknown) => log('warn', m),
        error: (m?: unknown) => log('error', m)
      }
      // an emitter without an error listener throws; what an error means is decided where the step was started
      updater.on('error', (e) => {
        log('error', e)
        if (state.kind === 'installing') installFailed = true
      })
      updater.on('download-progress', (progress) => dispatch({ type: 'progress', percent: progress.percent }))
      lib = { updater, newToken: () => new pack.CancellationToken() }
      return lib
    } catch (e) {
      log('error', e)
      if (mode === 'installed') mode = 'broken'
      broadcast()
      return null
    }
  })()
  return loading
}

function offerFrom(info: UpdateInfo): UpdateOffer {
  const installer = info.files?.find((f) => f.url.toLowerCase().endsWith('.exe')) ?? info.files?.[0]
  return {
    version: String(info.version),
    date: typeof info.releaseDate === 'string' ? info.releaseDate : null,
    size: typeof installer?.size === 'number' ? installer.size : null,
    notes: releaseNotes(info.releaseNotes)
  }
}

function asProblem(what: UpdateProblem | 'nothing-published'): UpdateProblem {
  return what === 'nothing-published' ? 'unreachable' : what
}

async function check(): Promise<void> {
  if ((mode !== 'installed' && mode !== 'portable') || !mayCheck(state)) return
  const loaded = await load()
  if (!loaded || !mayCheck(state)) return
  dispatch({ type: 'check' })
  try {
    const result = await loaded.updater.checkForUpdates()
    if (result?.isUpdateAvailable) dispatch({ type: 'found', offer: offerFrom(result.updateInfo) })
    else dispatch({ type: 'none' })
  } catch (e) {
    const what = classifyUpdateError(e)
    // a download site with no version on it yet is not a problem: the running version is the newest there is
    dispatch(what === 'nothing-published' ? { type: 'none' } : { type: 'check-failed', problem: what })
  }
}

async function download(): Promise<void> {
  if (mode !== 'installed' || state.kind !== 'available') return
  const loaded = await load()
  if (!loaded || state.kind !== 'available') return
  const token = loaded.newToken()
  downloading = token
  dispatch({ type: 'download' })
  try {
    await loaded.updater.downloadUpdate(token)
    dispatch({ type: 'downloaded' })
  } catch (e) {
    if (token.cancelled) dispatch({ type: 'download-cancelled' })
    else dispatch({ type: 'download-failed', problem: asProblem(classifyUpdateError(e)) })
  } finally {
    if (downloading === token) downloading = null
  }
}

/**
 * Close the app and let the installer replace it. The installer closes a running app by force
 * after about a second, so this refuses while any window could still lose work; from here on
 * no window may hold the app open (see quittingForUpdate).
 */
function install(): boolean {
  if (mode !== 'installed' || state.kind !== 'ready' || !lib || host.hasUnsaved()) return false
  const version = state.offer.version
  try {
    writeFileSync(markerPath(), JSON.stringify({ from: app.getVersion(), to: version, at: new Date().toISOString() }), 'utf8')
  } catch (e) {
    log('warn', e)
  }
  quitting = true
  installFailed = false
  dispatch({ type: 'install' })
  try {
    // silent, and start the app again afterwards: the installer's own pages would be a wizard to click through
    lib.updater.quitAndInstall(true, true)
  } catch (e) {
    log('error', e)
    installFailed = true
  }
  if (installFailed) {
    quitting = false
    rmSync(markerPath(), { force: true })
    dispatch({ type: 'install-failed' })
    return false
  }
  return true
}

/** True from the moment the installer was started: nothing may keep a window open any more. */
export function quittingForUpdate(): boolean {
  return quitting
}

export function startUpdates(windows: UpdateHost): void {
  host = windows
  mode = findMode()
  outcome = mode === 'installed' ? readOutcome() : null
  try {
    if (statSync(logPath()).size > MAX_LOG_BYTES) rmSync(logPath(), { force: true })
  } catch {
    // no log yet
  }
  // find out now whether the updater can be used at all, so the page can say so
  if (mode === 'installed' || mode === 'portable') void load()

  ipcMain.handle(IPC.updateStatus, (): UpdateStatus => {
    const now = status()
    outcome = null
    return now
  })
  ipcMain.handle(IPC.checkForUpdates, (): Promise<void> => check())
  ipcMain.handle(IPC.downloadUpdate, (): void => {
    // the download runs on; its progress and its end are told through the status
    void download()
  })
  ipcMain.handle(IPC.cancelUpdate, (): void => {
    downloading?.cancel()
  })
  ipcMain.handle(IPC.installUpdate, (): boolean => install())
  ipcMain.handle(IPC.openDownloadPage, async (): Promise<void> => {
    // always this one page; the window cannot use this to open anything else
    await shell.openExternal(RELEASES_PAGE)
  })
}
