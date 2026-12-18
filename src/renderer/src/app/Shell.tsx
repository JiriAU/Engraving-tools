import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { AppMenu } from './AppMenu'
import { useApp } from './appStore'
import { AboutDialog, NoticeToast, SaveFirstDialog, SettingsDialog } from './dialogs'
import { newProject, openProject, saveProject, startProjects, useProject } from './project'
import { TOOLS } from './toolRegistry'
import { UpdateDialog } from './UpdateDialog'
import { checkIfAtRest, startUpdates } from './updateStore'

/** The keys of the menu commands. They are left alone while a dialog is open. */
function useShortcuts(openSettings: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // AltGr arrives as Ctrl+Alt: that is typing, not a command
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (document.querySelector('dialog[open]')) return
      const key = e.key.toLowerCase()
      let run: (() => void) | null = null
      if (key === 's') run = () => void saveProject(e.shiftKey)
      else if (e.shiftKey) return
      else if (key === 'n') run = () => void newProject()
      else if (key === 'o') run = () => void openProject()
      else if (key === ',') run = openSettings
      // the digits by where they are on the keyboard: some layouts need Shift to type them
      else if (e.code === 'Digit1') run = () => useApp.getState().togglePanel('left')
      else if (e.code === 'Digit2') run = () => useApp.getState().togglePanel('right')
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSettings])
}

/**
 * The rail of tools scrolls when it holds more than fit. It fades out at an end that
 * has more, and the tool in use is brought into view.
 */
function useRail(toolId: string): { rail: RefObject<HTMLElement | null>; fade: string | undefined } {
  const rail = useRef<HTMLElement>(null)
  const [more, setMore] = useState({ above: false, below: false })
  useEffect(() => {
    const el = rail.current
    if (!el) return
    const update = (): void => {
      const above = el.scrollTop > 2
      const below = el.scrollTop + el.clientHeight < el.scrollHeight - 2
      setMore((m) => (m.above === above && m.below === below ? m : { above, below }))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [])
  useEffect(() => {
    rail.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [toolId])
  const fade =
    more.above || more.below
      ? `linear-gradient(to bottom, ${more.above ? 'transparent' : 'black'}, black 32px, black calc(100% - 32px), ${more.below ? 'transparent' : 'black'})`
      : undefined
  return { rail, fade }
}

/** The window's title says which project is open and whether it has changes. */
function useWindowTitle(): void {
  const name = useProject((s) => s.name)
  const dirty = useProject((s) => s.dirty)
  useEffect(() => {
    document.title = name ? `${dirty ? '● ' : ''}${name} – Engraving Tools` : 'Engraving Tools'
  }, [name, dirty])
}

export function Shell(): ReactNode {
  const toolId = useApp((s) => s.toolId)
  const setTool = useApp((s) => s.setTool)
  const active = TOOLS.find((t) => t.id === toolId) ?? TOOLS[0]
  const Active = active.component
  const [dialog, setDialog] = useState<'settings' | 'about' | 'update' | null>(null)
  const [openSettings] = useState(() => () => setDialog('settings'))
  const { rail, fade } = useRail(active.id)

  useEffect(() => startProjects(), [])
  useEffect(() => startUpdates(), [])
  useShortcuts(openSettings)
  useWindowTitle()

  return (
    <div className="flex h-full flex-col">
      <AppMenu
        onSettings={openSettings}
        onAbout={() => setDialog('about')}
        onCheckForUpdates={() => {
          setDialog('update')
          checkIfAtRest()
        }}
        onUpdates={() => setDialog('update')}
      />
      <div className="flex min-h-0 flex-1">
        <nav
          ref={rail}
          aria-label="Tools"
          className="flex w-[76px] shrink-0 flex-col items-center gap-1 scroll-py-9 overflow-y-auto border-r border-line bg-panel py-2 [scrollbar-width:none]"
          style={{ maskImage: fade }}
        >
          {TOOLS.map((tool) => {
            const Icon = tool.icon
            const current = tool.id === active.id
            return (
              <button
                key={tool.id}
                type="button"
                title={`${tool.name}: ${tool.description}`}
                aria-current={current ? 'page' : undefined}
                onClick={() => setTool(tool.id)}
                className={`flex w-[68px] shrink-0 flex-col items-center gap-1 rounded-md py-2 text-[10.5px] leading-tight transition-colors ${
                  current ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-raised hover:text-text'
                }`}
              >
                <Icon size={19} />
                {tool.short}
              </button>
            )
          })}
        </nav>
        <div className="min-w-0 flex-1">
          <Active />
        </div>
      </div>
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
      {dialog === 'update' && <UpdateDialog onClose={() => setDialog(null)} />}
      <SaveFirstDialog />
      <NoticeToast />
    </div>
  )
}
