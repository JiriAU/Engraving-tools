/**
 * The open project: which file it is, whether it has changes that are not
 * saved, and the commands of the File menu. What a project holds is up to the
 * tool; see ToolProject.
 */

import { create } from 'zustand'
import { type OpenedProject, PROJECT_EXTENSION, type RecentProject } from '../../../shared/api'
import { errorText, platform } from '../platform'
import { useApp } from './appStore'
import { readProjectFile, writeProjectFile } from './projectFile'
import type { ToolDefinition, ToolProject } from './tool'
import { TOOLS } from './toolRegistry'

export type Answer = 'save' | 'discard' | 'cancel'

export interface Notice {
  tone: 'good' | 'warn' | 'bad'
  text: string
}

interface ProjectStore {
  /** file name of the project; null while it has not been saved */
  name: string | null
  /** where the file is; null while it has not been saved, and in a browser */
  path: string | null
  /** the project differs from its file, or from a blank project while it has no file */
  dirty: boolean
  busy: 'open' | 'save' | null
  /** what the last command has to say */
  notice: Notice | null
  /** the question whether to save first is on screen */
  asking: boolean
  recent: RecentProject[]
}

export const useProject = create<ProjectStore>(() => ({
  name: null,
  path: null,
  dirty: false,
  busy: null,
  notice: null,
  asking: false,
  recent: []
}))

export function activeTool(): ToolDefinition {
  return TOOLS.find((t) => t.id === useApp.getState().toolId) ?? TOOLS[0]
}

/** The key of the project as it was last saved, opened or started. */
let clean: string | null = null
let answer: ((a: Answer) => void) | null = null

/**
 * The tool the open project belongs to: the tool in use when it keeps projects, otherwise the one
 * that does. A tool without projects of its own leaves the open project as it is, so the project
 * is still followed, and can still be saved on the way out, while such a tool is on screen.
 */
function projectTool(): ToolDefinition | undefined {
  const active = activeTool()
  return active.project ? active : TOOLS.find((t) => t.project)
}

function refreshDirty(): void {
  const project = projectTool()?.project
  if (!project) return
  clean ??= project.blankKey()
  const dirty = project.key() !== clean
  if (dirty !== useProject.getState().dirty) useProject.setState({ dirty })
}

function markClean(project: ToolProject): void {
  clean = project.key()
  useProject.setState({ dirty: false })
}

async function refreshRecent(): Promise<void> {
  try {
    useProject.setState({ recent: await platform.recentProjects() })
  } catch {
    // the list stays as it was
  }
}

/** A field that is being typed in takes its value when it loses the focus: do that before reading the project. */
function commitEdits(): void {
  const el = document.activeElement
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.blur()
}

/** Ask whether to save first. */
function ask(): Promise<Answer> {
  answer?.('cancel')
  return new Promise((resolve) => {
    answer = (a) => {
      answer = null
      useProject.setState({ asking: false })
      resolve(a)
    }
    useProject.setState({ asking: true })
  })
}

/** The answer to the question on screen. */
export function answerQuestion(a: Answer): void {
  answer?.(a)
}

/** True when the project on screen may be replaced: it has no changes, they were saved, or the user gave them up. */
async function mayDiscard(): Promise<boolean> {
  commitEdits()
  if (!useProject.getState().dirty) return true
  const a = await ask()
  if (a === 'cancel') return false
  // on the way out the open project is saved whichever tool is on screen
  if (a === 'save') return saveWith(projectTool(), false)
  return true
}

function idle(): boolean {
  const s = useProject.getState()
  return s.busy === null && !s.asking
}

export async function newProject(): Promise<void> {
  if (!idle()) return
  const project = activeTool().project
  if (!project || !(await mayDiscard())) return
  project.clear()
  useProject.setState({ name: null, path: null, notice: null })
  markClean(project)
}

async function show(file: OpenedProject): Promise<void> {
  const content = readProjectFile(file.text)
  const tool = TOOLS.find((t) => t.id === content.tool)
  if (!tool?.project) throw new Error('This project was made with a tool this version of the app does not have.')
  const problems = await tool.project.read(content.data)
  useApp.getState().setTool(tool.id)
  useProject.setState({
    name: file.name,
    path: file.path,
    notice:
      problems.length > 0
        ? { tone: 'warn', text: `Opened ${file.name}, but not all of it: ${problems.join(' ')}` }
        : { tone: 'good', text: `Opened ${file.name}` }
  })
  markClean(tool.project)
}

async function open(pick: () => Promise<OpenedProject | null>): Promise<void> {
  if (!idle() || !(await mayDiscard())) return
  useProject.setState({ busy: 'open', notice: null })
  try {
    const file = await pick()
    if (file) await show(file)
  } catch (e) {
    useProject.setState({ notice: { tone: 'bad', text: `The project could not be opened. ${errorText(e)}` } })
  } finally {
    useProject.setState({ busy: null })
    void refreshRecent()
  }
}

export function openProject(): Promise<void> {
  return open(() => platform.openProject())
}

export function openRecentProject(path: string): Promise<void> {
  return open(() => platform.openRecentProject(path))
}

export async function clearRecentProjects(): Promise<void> {
  await platform.clearRecentProjects()
  await refreshRecent()
}

/** Resolves to true when the project is on disk afterwards. */
async function saveWith(tool: ToolDefinition | undefined, saveAs: boolean): Promise<boolean> {
  const project = tool?.project
  if (!tool || !project || useProject.getState().busy !== null) return false
  commitEdits()
  useProject.setState({ busy: 'save', notice: null })
  try {
    const { name, path } = useProject.getState()
    const key = project.key()
    const text = writeProjectFile({ tool: tool.id, data: project.write() }, __APP_VERSION__)
    const saved = await platform.saveProject({
      path,
      saveAs,
      defaultName: name ?? `${project.suggestName()}.${PROJECT_EXTENSION}`,
      text
    })
    if (!saved) return false
    clean = key
    useProject.setState({ name: saved.name, path: saved.path, notice: { tone: 'good', text: `Saved ${saved.name}` } })
    refreshDirty()
    return true
  } catch (e) {
    useProject.setState({ notice: { tone: 'bad', text: `The project could not be saved. ${errorText(e)}` } })
    return false
  } finally {
    useProject.setState({ busy: null })
    void refreshRecent()
  }
}

/** The Save commands of the menu. They do nothing in a tool that keeps no projects. Resolves to true when the project is on disk afterwards. */
export function saveProject(saveAs = false): Promise<boolean> {
  return saveWith(activeTool(), saveAs)
}

export function dismissNotice(): void {
  useProject.setState({ notice: null })
}

/**
 * True when the window may go: nothing would be lost, the work was saved, or the user gave it up.
 * Asks first when work would be lost. Used for closing and for restarting to install an update.
 */
export async function mayClose(): Promise<boolean> {
  if (useProject.getState().asking) return false
  const { dirty, path } = useProject.getState()
  // a project that was never given a file is not asked about: its settings are kept by the app as before
  return !(dirty && path !== null) || (await mayDiscard())
}

/** Close the window, asking first when work would be lost. */
export async function closeWindow(): Promise<void> {
  if (!(await mayClose())) return
  await platform.setUnsaved(false)
  window.close()
}

/** The shell holds the window open while a saved project has changes. */
function guarded(s: ProjectStore): boolean {
  return s.dirty && s.path !== null
}

/** Tell the shell again whether closing would lose work, after the window was let go but then stayed. */
export function restoreGuard(): void {
  void platform.setUnsaved(guarded(useProject.getState()))
}

/** Start following the project. Returns the function that stops it. */
export function startProjects(): () => void {
  refreshDirty()
  // every tool that keeps projects is followed from the start, whichever tool the app opens in
  const watching = TOOLS.flatMap((t) => (t.project ? [t.project.watch(refreshDirty)] : []))
  const stopWatching = (): void => watching.forEach((stop) => stop())
  const stopGuard = useProject.subscribe((s, before) => {
    if (guarded(s) !== guarded(before)) void platform.setUnsaved(guarded(s))
  })
  const stopClose = platform.onCloseRequest(() => void closeWindow())
  void refreshRecent()
  return () => {
    stopWatching()
    stopGuard()
    stopClose()
  }
}
