import { Check } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'

export type MenuEntry =
  | {
      kind: 'item'
      label: string
      /** said after the label in lighter text, e.g. the folder of a file */
      detail?: string
      /** the keys that do the same, as text */
      shortcut?: string
      disabled?: boolean
      /** given for an entry that is switched on and off */
      checked?: boolean
      title?: string
      onSelect: () => void
    }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string }

export interface MenuDefinition {
  id: string
  label: string
  entries: MenuEntry[]
}

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

const ITEMS = '[role^="menuitem"]:not(:disabled)'

function List(props: {
  label: string
  entries: MenuEntry[]
  /** opened from the keyboard: start on the first entry */
  focusFirst: boolean
  onClose: () => void
  /** go to the menu before or after this one */
  onStep: (dir: 1 | -1) => void
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const items = (): HTMLButtonElement[] => [...(ref.current?.querySelectorAll<HTMLButtonElement>(ITEMS) ?? [])]

  useEffect(() => {
    if (props.focusFirst) items()[0]?.focus()
    // only when the menu opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const go = (i: number): void => {
      e.preventDefault()
      list[(i + list.length) % list.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(-1)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      props.onStep(e.key === 'ArrowRight' ? 1 : -1)
    } else if (e.key === 'Tab') {
      props.onClose()
    }
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={props.label}
      onKeyDown={onKeyDown}
      className="absolute top-full left-0 z-50 mt-px max-w-[460px] min-w-[250px] rounded-md border border-line-strong bg-raised py-1 shadow-xl shadow-black/60"
    >
      {props.entries.map((entry, i) => {
        if (entry.kind === 'separator') return <div key={i} role="separator" className="my-1 border-t border-line" />
        if (entry.kind === 'heading') {
          return (
            <div key={i} className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">
              {entry.label}
            </div>
          )
        }
        const toggle = entry.checked !== undefined
        return (
          <button
            key={i}
            type="button"
            role={toggle ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={toggle ? entry.checked : undefined}
            disabled={entry.disabled}
            title={entry.title}
            onPointerMove={(e) => {
              if (document.activeElement !== e.currentTarget) e.currentTarget.focus()
            }}
            onClick={() => {
              props.onClose()
              entry.onSelect()
            }}
            className="flex h-7 w-full items-center gap-2 pr-3 pl-2 text-left whitespace-nowrap focus:bg-accent-soft disabled:opacity-45"
          >
            <span className="flex w-4 shrink-0 justify-center text-accent">{entry.checked && <Check size={13} strokeWidth={3} />}</span>
            <span className="shrink-0">{entry.label}</span>
            {entry.detail && <span className="min-w-0 truncate text-[12px] text-faint">{entry.detail}</span>}
            <span className="flex-1" />
            {entry.shortcut && <span className="tabular shrink-0 pl-6 text-[12px] text-faint">{entry.shortcut}</span>}
          </button>
        )
      })}
    </div>
  )
}

/**
 * A row of menus that drop down. Click or press Enter to open one; the arrow
 * keys move through its entries and across to the next menu, Escape closes.
 */
export function MenuBar(props: { menus: MenuDefinition[]; ariaLabel: string }): ReactNode {
  const { menus } = props
  const [openId, setOpenId] = useState<string | null>(null)
  const [fromKeys, setFromKeys] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())

  useEffect(() => {
    if (!openId) return
    const onDown = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenId(null)
    }
    const close = (): void => setOpenId(null)
    // wherever the focus is: a menu opened with the mouse leaves it where it was
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      const inside = rootRef.current?.contains(document.activeElement)
      setOpenId(null)
      if (inside) buttons.current.get(openId)?.focus()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', close)
    }
  }, [openId])

  const open = (id: string, keys: boolean): void => {
    setFromKeys(keys)
    setOpenId(id)
  }
  const neighbour = (id: string, dir: 1 | -1): MenuDefinition => {
    const i = menus.findIndex((m) => m.id === id)
    return menus[(i + dir + menus.length) % menus.length]
  }

  return (
    <div ref={rootRef} role="menubar" aria-label={props.ariaLabel} className="flex h-full items-stretch">
      {menus.map((menu) => {
        const isOpen = menu.id === openId
        return (
          <div key={menu.id} className="relative flex items-center">
            <button
              ref={(el) => {
                if (el) buttons.current.set(menu.id, el)
                else buttons.current.delete(menu.id)
              }}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              data-menu={menu.id}
              onClick={() => (isOpen ? setOpenId(null) : open(menu.id, false))}
              onPointerEnter={() => {
                if (openId && !isOpen) open(menu.id, false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || ((e.key === 'Enter' || e.key === ' ') && !isOpen)) {
                  e.preventDefault()
                  if (isOpen) rootRef.current?.querySelector<HTMLButtonElement>(`[role="menu"] ${ITEMS}`)?.focus()
                  else open(menu.id, true)
                } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault()
                  const next = neighbour(menu.id, e.key === 'ArrowRight' ? 1 : -1)
                  buttons.current.get(next.id)?.focus()
                  if (openId) open(next.id, false)
                }
              }}
              className={cx(
                'h-6 rounded px-2.5 text-[13px] transition-colors',
                isOpen ? 'bg-raised text-text' : 'text-muted hover:bg-raised hover:text-text'
              )}
            >
              {menu.label}
            </button>
            {isOpen && (
              <List
                label={menu.label}
                entries={menu.entries}
                focusFirst={fromKeys}
                onClose={() => setOpenId(null)}
                onStep={(dir) => open(neighbour(menu.id, dir).id, true)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
