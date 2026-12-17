import { X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'

/**
 * A window on top of the app that has to be answered or closed before going
 * on. Escape and a click beside it close it. The control marked with
 * `data-autofocus` gets the focus when it opens.
 */
export function Dialog(props: {
  title: string
  onClose: () => void
  children: ReactNode
  /** buttons along the bottom */
  footer?: ReactNode
  width?: number
}): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!el.open) el.showModal()
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => el.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        props.onClose()
      }}
      onMouseDown={(e) => {
        // the dialog itself is only hit beside its content: on the dimmed page
        if (e.target === e.currentTarget) props.onClose()
      }}
      style={{ width: props.width ?? 460 }}
      className="m-auto max-w-[calc(100vw-48px)] rounded-lg border border-line-strong bg-panel p-0 text-text shadow-2xl shadow-black/70 backdrop:bg-black/55"
    >
      <div className="flex max-h-[calc(100vh-80px)] flex-col">
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line pr-2 pl-4">
          <h2 id={titleId} className="m-0 truncate text-[14px] font-semibold">
            {props.title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            title="Close"
            onClick={props.onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-text"
          >
            <X size={15} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3.5">{props.children}</div>
        {props.footer && <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">{props.footer}</footer>}
      </div>
    </dialog>
  )
}
