import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Dialog } from '../ui/Dialog'
import { findTools } from './toolList'
import { TOOL_GROUPS, TOOLS } from './toolRegistry'

/** The key that opens the finder, as the menu and the tooltips name it. */
export const FINDER_SHORTCUT = 'Ctrl+K'

/**
 * Open a tool by typing a few letters of its name or of what it does (Ctrl+K). Arrows move through
 * what was found, Enter opens it. Hidden tools are found too.
 */
export function ToolFinder(props: { activeId: string; onOpen: (id: string) => void; onClose: () => void }): ReactNode {
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const found = findTools(TOOLS, TOOL_GROUPS, typed)
  const chosen = found[Math.min(at, found.length - 1)]
  const groupName = new Map(TOOL_GROUPS.map((g) => [g.id, g.name]))

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, typed])

  const open = (id: string): void => {
    props.onClose()
    props.onOpen(id)
  }

  return (
    <Dialog title="Open a tool" width={440} onClose={props.onClose}>
      <input
        data-autofocus
        aria-label="Tool to open"
        role="combobox"
        aria-expanded
        aria-controls="tool-finder-list"
        aria-activedescendant={chosen ? `tool-finder-${chosen.id}` : undefined}
        placeholder="Type a few letters of a tool's name or what it does"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (found.length > 0) setAt((i) => (Math.min(i, found.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (chosen) open(chosen.id)
          }
        }}
        className="h-8 rounded-md border border-line bg-field px-2.5 text-[13px] text-text outline-none focus:border-accent"
      />
      <ul ref={list} id="tool-finder-list" role="listbox" aria-label="Tools found" className="m-0 flex max-h-[360px] list-none flex-col gap-0.5 overflow-y-auto p-0">
        {found.map((tool) => {
          const Icon = tool.icon
          const selected = tool === chosen
          return (
            <li
              key={tool.id}
              id={`tool-finder-${tool.id}`}
              role="option"
              aria-selected={selected}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => open(tool.id)}
              onMouseMove={() => setAt(found.indexOf(tool))}
              className={`flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 ${selected ? 'bg-accent-soft' : ''}`}
            >
              <Icon size={16} className={`mt-0.5 shrink-0 ${selected ? 'text-accent' : 'text-muted'}`} />
              <div className="min-w-0">
                <div className="text-[13px] text-text">
                  {tool.name}
                  <span className="ml-2 text-[11.5px] text-faint">{groupName.get(tool.group)}</span>
                  {tool.id === props.activeId && <span className="ml-2 text-[11.5px] text-faint">open now</span>}
                </div>
                <div className="truncate text-[12px] text-muted">{tool.description}</div>
              </div>
            </li>
          )
        })}
        {found.length === 0 && <li className="px-2 py-3 text-[12.5px] text-muted">No tool matches “{typed.trim()}”.</li>}
      </ul>
    </Dialog>
  )
}
