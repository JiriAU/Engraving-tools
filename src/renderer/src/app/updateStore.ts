/**
 * App updates as the window sees them. The desktop shell does the work and reports where
 * things stand; nothing is downloaded or installed unless one of the commands here asks for it.
 */

import { create } from 'zustand'
import type { UpdateStatus } from '../../../shared/updates'
import { isDesktop, platform } from '../platform'
import { useApp } from './appStore'
import { mayClose, restoreGuard, useProject } from './project'

/** After the app starts, before it looks for a newer version: the window comes first. */
const START_DELAY = 3000
/** An app that stays open looks again after this long, when its window is next used. */
const LOOK_AGAIN_AFTER = 24 * 60 * 60 * 1000

export const useUpdates = create<{ status: UpdateStatus | null }>(() => ({ status: null }))

let lastCheck = 0

/** Nothing is under way and nothing is waiting for an answer: looking again would not disturb. */
function atRest(): boolean {
  const kind = useUpdates.getState().status?.state.kind
  return kind === 'idle' || kind === 'current' || kind === 'error'
}

/** Look for a newer version now. */
export function checkNow(): void {
  lastCheck = Date.now()
  void platform.checkForUpdates().catch(() => {})
}

/** Look for a newer version unless one was already found, is downloading or is ready. */
export function checkIfAtRest(): void {
  if (atRest()) checkNow()
}

export function downloadUpdate(): void {
  void platform.downloadUpdate().catch(() => {})
}

export function cancelDownload(): void {
  void platform.cancelUpdate().catch(() => {})
}

export function openDownloadPage(): void {
  void platform.openDownloadPage().catch(() => {})
}

/**
 * Close the app, install the downloaded version and start again. The installer closes the app by
 * force, so what closing the window would ask is asked first, and nothing starts on Cancel.
 */
export async function restartToUpdate(): Promise<void> {
  if (!(await mayClose())) return
  await platform.setUnsaved(false)
  let started = false
  try {
    started = await platform.installUpdate()
  } catch {
    started = false
  }
  // the app stays open after all: closing must ask again
  if (!started) restoreGuard()
}

/** Start following the updates. Returns the function that stops it. */
export function startUpdates(): () => void {
  if (!isDesktop) return () => {}
  lastCheck = Date.now()
  const stopListening = platform.onUpdateStatus((status) => useUpdates.setState({ status }))
  void platform
    .updateStatus()
    .then((status) => {
      // a change may have been reported while this answer was on its way: that one is newer
      useUpdates.setState((s) => ({ status: s.status ?? status }))
      if (status.outcome?.kind === 'updated') {
        useProject.setState({ notice: { tone: 'good', text: `Updated to version ${status.outcome.version}` } })
      } else if (status.outcome?.kind === 'missed') {
        useProject.setState({
          notice: { tone: 'warn', text: `Version ${status.outcome.version} was not installed. Try again from Help > Check for updates.` }
        })
      }
    })
    .catch(() => {})

  // Only an app that has not looked yet looks at the start, so loading the page again does not ask twice.
  const atStart = setTimeout(() => {
    if (useApp.getState().checkOnStart && useUpdates.getState().status?.state.kind === 'idle') checkNow()
  }, START_DELAY)
  const onFocus = (): void => {
    if (useApp.getState().checkOnStart && Date.now() - lastCheck > LOOK_AGAIN_AFTER && atRest()) checkNow()
  }
  window.addEventListener('focus', onFocus)

  return () => {
    stopListening()
    clearTimeout(atStart)
    window.removeEventListener('focus', onFocus)
  }
}
