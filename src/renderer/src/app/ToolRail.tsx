import { ChevronDown, ChevronRight, ChevronUp, EyeOff, Pin, PinOff } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useApp } from './appStore'
import { railEntries } from './toolList'
import { TOOL_GROUPS, TOOLS, type ToolDefinition } from './toolRegistry'

/**
 * The rail of tools scrolls when it holds more than fit. It fades out at an end that has more, with
 * an arrow there to scroll by, and the tool in use is brought into view.
 */
function useRail(toolId: string): { rail: RefObject<HTMLElement | null>; more: { above: boolean; below: boolean } } {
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
    // folding a group changes what the rail holds, not its own size
    const content = new MutationObserver(update)
    content.observe(el, { childList: true, subtree: true })
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
      content.disconnect()
    }
  }, [])
  useEffect(() => {
    rail.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [toolId])
  return { rail, more }
}

/** The small menu of a tool in the rail, from a right click or the menu key. */
function ToolMenu(props: { tool: ToolDefinition; at: { x: number; y: number }; onClose: () => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const pinned = useApp((s) => s.bar.pinned.includes(props.tool.id))
  const setPinned = useApp((s) => s.setPinned)
  const setHidden = useApp((s) => s.setHidden)
  const [at, setAt] = useState(props.at)
  // kept inside the window
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    setAt({ x: Math.min(props.at.x, window.innerWidth - box.width - 4), y: Math.min(props.at.y, window.innerHeight - box.height - 4) })
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [props.at])
  useEffect(() => {
    const away = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) props.onClose()
    }
    window.addEventListener('mousedown', away)
    window.addEventListener('blur', props.onClose)
    return () => {
      window.removeEventListener('mousedown', away)
      window.removeEventListener('blur', props.onClose)
    }
  }, [props])
  const item = 'flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] text-text outline-none hover:bg-accent-soft focus:bg-accent-soft'
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={props.tool.name}
      style={{ left: at.x, top: at.y }}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault()
          props.onClose()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
        }
      }}
      className="fixed z-50 min-w-[190px] rounded-md border border-line-strong bg-raised py-1 shadow-xl shadow-black/60"
    >
      <div className="px-3 pt-1 pb-1.5 text-[11.5px] text-faint">{props.tool.name}</div>
      <button
        type="button"
        role="menuitem"
        className={item}
        onClick={() => {
          setPinned(props.tool.id, !pinned)
          props.onClose()
        }}
      >
        {pinned ? <PinOff size={14} /> : <Pin size={14} />}
        {pinned ? 'Unpin from the top' : 'Pin to the top'}
      </button>
      <button
        type="button"
        role="menuitem"
        className={item}
        onClick={() => {
          setHidden(props.tool.id, true)
          props.onClose()
        }}
      >
        <EyeOff size={14} />
        Hide from the bar
      </button>
    </div>
  )
}

/**
 * The tools down the left of the window, in their groups, pinned ones on top. A group folds away
 * by its heading; a tool's own menu (right click) pins or hides it. Hidden tools are still in the
 * View menu and found with Ctrl+K, and come back in Settings.
 */
export function ToolRail(props: { activeId: string; onOpen: (id: string) => void }): ReactNode {
  const bar = useApp((s) => s.bar)
  const setFolded = useApp((s) => s.setFolded)
  const { rail, more } = useRail(props.activeId)
  const [menu, setMenu] = useState<{ tool: ToolDefinition; at: { x: number; y: number } } | null>(null)
  const entries = railEntries(TOOLS, TOOL_GROUPS, bar, props.activeId)
  const fade =
    more.above || more.below
      ? `linear-gradient(to bottom, ${more.above ? 'transparent' : 'black'}, black 32px, black calc(100% - 32px), ${more.below ? 'transparent' : 'black'})`
      : undefined
  const scrollBy = (dy: number): void => rail.current?.scrollBy({ top: dy, behavior: 'smooth' })
  const arrow = 'absolute left-1/2 z-10 flex h-5 w-8 -translate-x-1/2 items-center justify-center rounded text-muted hover:bg-raised hover:text-text'

  return (
    <div className="relative flex w-[76px] shrink-0 border-r border-line bg-panel">
      <nav
        ref={rail}
        aria-label="Tools"
        className="flex w-full flex-col items-center gap-1 scroll-py-9 overflow-y-auto py-2 [scrollbar-width:none]"
        style={{ maskImage: fade }}
      >
        {entries.map((entry, i) => {
          if (entry.kind === 'group') {
            const Chevron = entry.folded ? ChevronRight : ChevronDown
            return (
              <button
                key={`group:${entry.id}`}
                type="button"
                data-group={entry.id}
                aria-expanded={!entry.folded}
                title={entry.folded ? `Show the ${entry.name.toLowerCase()} tools` : `Fold away the ${entry.name.toLowerCase()} tools`}
                onClick={() => setFolded(entry.id, !entry.folded)}
                className={`flex w-[68px] shrink-0 items-start justify-center gap-0.5 rounded px-0.5 text-center text-[10px] leading-[1.15] font-semibold text-faint hover:text-muted ${
                  i > 0 ? 'mt-1.5 border-t border-line pt-2' : ''
                }`}
              >
                <Chevron size={10} className="mt-px shrink-0" />
                <span>
                  {entry.name}
                  {entry.folded && <span className="font-normal"> +{entry.count}</span>}
                </span>
              </button>
            )
          }
          const tool = entry.tool
          const Icon = tool.icon
          const current = tool.id === props.activeId
          return (
            <button
              key={`${entry.pinned ? 'pin' : 'tool'}:${tool.id}`}
              type="button"
              data-tool-id={tool.id}
              title={`${tool.name}: ${tool.description}`}
              aria-current={current ? 'page' : undefined}
              onClick={() => props.onOpen(tool.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                // from the keyboard the menu opens beside the button
                const box = e.currentTarget.getBoundingClientRect()
                const fromKeys = e.clientX === 0 && e.clientY === 0
                setMenu({ tool, at: fromKeys ? { x: box.right, y: box.top } : { x: e.clientX, y: e.clientY } })
              }}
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
      {more.above && (
        <button type="button" aria-label="Scroll the tools up" tabIndex={-1} onClick={() => scrollBy(-160)} className={`${arrow} top-0.5`}>
          <ChevronUp size={14} />
        </button>
      )}
      {more.below && (
        <button type="button" aria-label="Scroll the tools down" tabIndex={-1} onClick={() => scrollBy(160)} className={`${arrow} bottom-0.5`}>
          <ChevronDown size={14} />
        </button>
      )}
      {menu && <ToolMenu tool={menu.tool} at={menu.at} onClose={() => setMenu(null)} />}
    </div>
  )
}

/** The tool bar's part of the Settings window: which tools it shows, and which are pinned on top. */
export function ToolBarSettings(): ReactNode {
  const bar = useApp((s) => s.bar)
  const setPinned = useApp((s) => s.setPinned)
  const setHidden = useApp((s) => s.setHidden)
  const changed = bar.pinned.length > 0 || bar.hidden.length > 0
  return (
    <div data-settings="tool-bar" className="flex flex-col gap-2">
      <h3 className="m-0 mt-1 text-[13px] font-semibold">Tool bar</h3>
      <p className="m-0 text-[12.5px] leading-snug text-muted">
        Untick the tools you do not use to leave them out of the bar; they stay in the View menu and in Open a tool (Ctrl+K). Pinned tools go to the top. A right click on a tool in the bar does the same.
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {TOOL_GROUPS.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">{group.name}</div>
            {TOOLS.filter((t) => t.group === group.id).map((tool) => {
              const pinned = bar.pinned.includes(tool.id)
              const shown = !bar.hidden.includes(tool.id)
              return (
                <div key={tool.id} className="flex items-center gap-1.5 text-[12.5px]">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      data-show-tool={tool.id}
                      checked={shown}
                      onChange={(e) => setHidden(tool.id, !e.target.checked)}
                      className="h-3.5 w-3.5 shrink-0 accent-(--color-accent)"
                    />
                    <span className={`truncate ${shown ? 'text-text' : 'text-faint'}`}>{tool.name}</span>
                  </label>
                  <button
                    type="button"
                    data-pin-tool={tool.id}
                    aria-pressed={pinned}
                    aria-label={`${pinned ? 'Unpin' : 'Pin'} ${tool.name}`}
                    title={pinned ? 'Pinned to the top of the bar' : 'Pin to the top of the bar'}
                    onClick={() => setPinned(tool.id, !pinned)}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-raised ${pinned ? 'text-accent' : 'text-faint hover:text-text'}`}
                  >
                    <Pin size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {changed && (
        <div>
          <button
            type="button"
            onClick={() => {
              for (const id of bar.pinned) setPinned(id, false)
              for (const id of bar.hidden) setHidden(id, false)
            }}
            className="rounded px-1.5 py-0.5 text-[12px] text-accent hover:bg-raised"
          >
            Show every tool, none pinned
          </button>
        </div>
      )}
    </div>
  )
}
