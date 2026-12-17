import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react'

export interface SidePanelState {
  open: boolean
  /** width while open, in pixels */
  width: number
}

/** Width of the strip that is left of a hidden panel. */
const RAIL = 22

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * A panel along the left or right edge of the window. Its inner edge can be
 * dragged to make it wider or narrower; dragged most of the way to the window
 * edge, the panel hides. A hidden panel leaves a narrow strip: click it or
 * drag it to pull the panel back. What is in the panel stays as it is while
 * hidden.
 */
export function SidePanel(props: {
  side: 'left' | 'right'
  /** what the panel holds, shown on the strip of a hidden panel */
  label: string
  state: SidePanelState
  min: number
  max: number
  onChange: (state: SidePanelState) => void
  children: ReactNode
}): ReactNode {
  const { side, state, min, max, onChange } = props
  /** what the panel looks like while its edge is being dragged */
  const [live, setLive] = useState<SidePanelState | null>(null)
  const drag = useRef<{ x: number; width: number; moved: boolean; last: SidePanelState } | null>(null)
  const shown = live ?? state
  /** +1 where moving the pointer right makes the panel wider */
  const dir = side === 'left' ? 1 : -1
  const clamp = (w: number): number => Math.round(Math.min(max, Math.max(min, w)))

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, width: state.open ? state.width : RAIL, moved: false, last: state }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) * dir
    if (!d.moved && Math.abs(dx) < 3) return
    d.moved = true
    const width = d.width + dx
    // under half the smallest width the panel is on its way out
    d.last = width < min / 2 ? { open: false, width: state.width } : { open: true, width: clamp(width) }
    setLive(d.last)
  }
  const onPointerUp = (): void => {
    const d = drag.current
    drag.current = null
    setLive(null)
    if (d?.moved) onChange(d.last)
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onChange({ ...state, open: !state.open })
    } else if (state.open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      onChange({ open: true, width: clamp(state.width + (e.key === 'ArrowRight' ? 16 : -16) * dir) })
    }
  }

  const Chevron = (side === 'left') === shown.open ? ChevronLeft : ChevronRight

  return (
    <aside
      aria-label={props.label}
      data-panel={side}
      data-open={shown.open}
      style={{ width: shown.open ? shown.width : RAIL }}
      className={cx('relative flex min-h-0 shrink-0 bg-panel', side === 'left' ? 'border-r border-line' : 'border-l border-line')}
    >
      <div hidden={!shown.open} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]">
        {props.children}
      </div>
      {!shown.open && (
        <button
          type="button"
          title={`Show the ${props.label} panel`}
          aria-label={`Show the ${props.label} panel`}
          onClick={() => onChange({ ...state, open: true })}
          className="group/rail flex min-h-0 flex-1 flex-col items-center gap-2 overflow-hidden pt-2.5 hover:bg-raised"
        >
          <Chevron size={14} className="shrink-0 text-muted group-hover/rail:text-text" />
          <span className="text-[11px] font-semibold tracking-wider whitespace-nowrap text-muted uppercase [writing-mode:vertical-rl] group-hover/rail:text-text">
            {props.label}
          </span>
        </button>
      )}
      {/* the edge that is dragged */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Width of the ${props.label} panel`}
        aria-valuenow={shown.open ? shown.width : 0}
        aria-valuemin={0}
        aria-valuemax={max}
        tabIndex={0}
        title="Drag to resize. Double-click to hide or show."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => onChange({ ...state, open: !state.open })}
        onKeyDown={onKeyDown}
        className={cx(
          'group absolute top-0 bottom-0 z-20 w-[7px] cursor-col-resize touch-none',
          side === 'left' ? '-right-1' : '-left-1'
        )}
      >
        <span
          aria-hidden
          className={cx(
            'absolute top-0 bottom-0 left-[2px] w-[3px] transition-colors group-hover:bg-accent/70 group-focus-visible:bg-accent/70',
            live && 'bg-accent'
          )}
        />
      </div>
    </aside>
  )
}
