/** The side panels a tool lays its settings out in. Where they stand is kept by the app. */

import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react'
import type { ReactNode } from 'react'
import { Section } from '../ui/controls'
import { SidePanel } from '../ui/SidePanel'
import { PANEL_MAX, PANEL_MIN, type PanelSide, useApp } from './appStore'

/** The keys that hide and show a panel, as the menu and the tooltips name them. */
export const PANEL_SHORTCUT: Record<PanelSide, string> = { left: 'Ctrl+1', right: 'Ctrl+2' }

/** A panel on one side of the tool. It can be made wider, hidden and pulled back. */
export function ToolPanel(props: { side: PanelSide; label: string; children: ReactNode }): ReactNode {
  const state = useApp((s) => s.panels[props.side])
  const setPanel = useApp((s) => s.setPanel)
  return (
    <SidePanel side={props.side} label={props.label} state={state} min={PANEL_MIN} max={PANEL_MAX} onChange={(next) => setPanel(props.side, next)}>
      {props.children}
    </SidePanel>
  )
}

/** A part of a panel that folds away, and is still folded the next time the app is opened. */
export function PanelSection(props: {
  /** the same id always: it is what the folded state is kept under */
  id: string
  title: string
  defaultOpen?: boolean
  problem?: boolean
  children: ReactNode
}): ReactNode {
  const saved = useApp((s) => s.sections[props.id])
  const setSection = useApp((s) => s.setSection)
  return (
    <Section
      id={props.id}
      title={props.title}
      open={saved ?? props.defaultOpen ?? true}
      onToggle={(open) => setSection(props.id, open)}
      problem={props.problem}
    >
      {props.children}
    </Section>
  )
}

/** The button that hides a panel and brings it back, for the toolbar next to it. */
export function PanelToggle(props: { side: PanelSide }): ReactNode {
  const open = useApp((s) => s.panels[props.side].open)
  const togglePanel = useApp((s) => s.togglePanel)
  const Icon = props.side === 'left' ? (open ? PanelLeftClose : PanelLeftOpen) : open ? PanelRightClose : PanelRightOpen
  const label = `${open ? 'Hide' : 'Show'} the ${props.side} panel`
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={open}
      title={`${label} (${PANEL_SHORTCUT[props.side]})`}
      onClick={() => togglePanel(props.side)}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-text"
    >
      <Icon size={16} />
    </button>
  )
}
