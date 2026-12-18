import { ChevronDown } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/* ---------- layout ---------- */

/**
 * A titled part of a panel that folds away. It keeps track of being open
 * itself, unless `open` and `onToggle` are given.
 */
export function Section(props: {
  title: string
  children: ReactNode
  defaultOpen?: boolean
  open?: boolean
  onToggle?: (open: boolean) => void
  /** something in here has to be fixed; said in the heading, so it shows while folded away */
  problem?: boolean
  aside?: ReactNode
  /** for finding the section from outside */
  id?: string
}): ReactNode {
  const [own, setOwn] = useState(props.defaultOpen ?? true)
  const open = props.open ?? own
  const toggle = (): void => {
    setOwn(!open)
    props.onToggle?.(!open)
  }
  return (
    <section data-section={props.id} className="border-b border-line">
      <div className={cx('flex items-center gap-2 px-4 pt-3', open ? 'pb-2' : 'pb-3')}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex flex-1 items-center gap-1.5 text-left text-[11px] font-semibold tracking-wider text-muted uppercase hover:text-text"
        >
          <ChevronDown size={13} className={cx('transition-transform', !open && '-rotate-90')} />
          {props.title}
          {props.problem && <span className="ml-1 tracking-normal text-bad normal-case">needs fixing</span>}
        </button>
        {props.aside}
      </div>
      {open && <div className="flex flex-col gap-2.5 px-4 pb-4">{props.children}</div>}
    </section>
  )
}

export function Field(props: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }): ReactNode {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={props.htmlFor} className="shrink-0 text-text">
          {props.label}
        </label>
        <div className="flex min-w-0 justify-end">{props.children}</div>
      </div>
      {props.hint && <p className="m-0 text-[12px] leading-snug text-faint">{props.hint}</p>}
    </div>
  )
}

export function Note(props: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode }): ReactNode {
  const tone = props.tone ?? 'info'
  return (
    <div
      className={cx(
        'rounded-md border px-2.5 py-2 text-[12px] leading-snug',
        tone === 'info' && 'border-line bg-raised text-muted',
        tone === 'warn' && 'border-warn/40 bg-warn/10 text-warn',
        tone === 'bad' && 'border-bad/40 bg-bad/10 text-bad',
        tone === 'good' && 'border-good/40 bg-good/10 text-good'
      )}
    >
      {props.children}
    </div>
  )
}

/* ---------- inputs ---------- */

function formatValue(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return ''
  return String(+v.toFixed(decimals))
}

/**
 * Number field. The value is stored in base units (millimetres); `factor`
 * converts to what is shown, e.g. 1/25.4 for inches or pi for circumference.
 * Changes are committed on blur, Enter and the arrow keys, not on every key.
 */
export function NumberInput(props: {
  id?: string
  value: number
  onChange: (value: number) => void
  factor?: number
  unit?: string
  min?: number
  max?: number
  step?: number
  decimals?: number
  width?: number
  disabled?: boolean
  ariaLabel?: string
}): ReactNode {
  const factor = props.factor ?? 1
  const decimals = props.decimals ?? 2
  const shown = formatValue(props.value * factor, decimals)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  /** Escape was pressed: the field is left without taking what was typed */
  const givenUp = useRef(false)
  useEffect(() => {
    if (!editing) setText(shown)
  }, [shown, editing])

  const commit = (raw: string): void => {
    const parsed = Number(raw.replace(',', '.'))
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setText(shown)
      return
    }
    let v = parsed / factor
    if (props.min !== undefined) v = Math.max(props.min, v)
    if (props.max !== undefined) v = Math.min(props.max, v)
    props.onChange(v)
    setText(formatValue(v * factor, decimals))
  }

  const nudge = (dir: number, big: boolean): void => {
    const step = (props.step ?? 1) * (big ? 10 : 1)
    const current = Number(text.replace(',', '.'))
    const base = Number.isFinite(current) ? current : props.value * factor
    commit(String(+(base + dir * step).toFixed(6)))
  }

  return (
    <div
      className={cx(
        'flex h-7 items-center rounded-md border border-line bg-field focus-within:border-accent',
        props.disabled && 'opacity-50'
      )}
      style={{ width: props.width ?? 104 }}
    >
      <input
        id={props.id}
        aria-label={props.ariaLabel}
        inputMode="decimal"
        disabled={props.disabled}
        className="tabular h-full w-full min-w-0 bg-transparent px-2 text-right outline-none"
        value={text}
        onFocus={(e) => {
          setEditing(true)
          e.currentTarget.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => {
          setEditing(false)
          if (givenUp.current) {
            givenUp.current = false
            setText(shown)
          } else {
            commit(e.target.value)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(e.currentTarget.value)
            e.currentTarget.select()
          } else if (e.key === 'Escape') {
            // gives up the edit only: in a dialog, Escape must not close the dialog as well
            e.preventDefault()
            givenUp.current = true
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
          }
        }}
      />
      {props.unit && <span className="pr-2 pl-0.5 text-[12px] text-faint">{props.unit}</span>}
    </div>
  )
}

export function Segmented<T extends string>(props: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; title?: string }[]
  full?: boolean
  ariaLabel?: string
}): ReactNode {
  return (
    <div
      role="radiogroup"
      aria-label={props.ariaLabel}
      className={cx('inline-flex rounded-md border border-line bg-field p-0.5', props.full && 'flex w-full')}
    >
      {props.options.map((o) => {
        const active = o.value === props.value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.title}
            onClick={() => props.onChange(o.value)}
            className={cx(
              'h-6 rounded-[5px] px-2.5 text-[12px] whitespace-nowrap transition-colors',
              props.full && 'flex-1',
              active ? 'bg-accent font-semibold text-accent-ink' : 'text-muted hover:text-text'
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Select<T extends string>(props: {
  id?: string
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  width?: number | string
  ariaLabel?: string
}): ReactNode {
  return (
    <select
      id={props.id}
      aria-label={props.ariaLabel}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as T)}
      className="h-7 rounded-md border border-line bg-field pl-2 text-text outline-none focus:border-accent"
      style={{ width: props.width ?? 170 }}
    >
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Slider(props: {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  leftLabel?: string
  rightLabel?: string
  ariaLabel: string
}): ReactNode {
  return (
    <div className="flex flex-col gap-1">
      <input
        type="range"
        aria-label={props.ariaLabel}
        min={props.min ?? 0}
        max={props.max ?? 1}
        step={props.step ?? 0.01}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full"
      />
      {(props.leftLabel || props.rightLabel) && (
        <div className="flex justify-between text-[11px] text-faint">
          <span>{props.leftLabel}</span>
          <span>{props.rightLabel}</span>
        </div>
      )}
    </div>
  )
}

/** How often a slider that is being dragged passes its value on, in milliseconds. */
const SLIDER_PACE = 50

/**
 * A slider with a number field beside it: drag to try values out, type to set
 * one exactly. Both show the same value, stored in base units like
 * NumberInput's. The slider covers the usual range; the field may go beyond
 * it, and the thumb then rests at the end.
 *
 * While the slider is dragged, the value is passed on at most every 50 ms and
 * once more at the end. The thumb follows the pointer meanwhile, however long
 * the work behind each change takes.
 */
export function SliderNumber(props: {
  value: number
  onChange: (value: number) => void
  /** limits of the number field, in base units */
  min: number
  max?: number
  /** ends of the slider in base units, where they differ from the field's limits */
  sliderMin?: number
  sliderMax?: number
  factor?: number
  unit?: string
  decimals?: number
  /** step of the field's arrow keys, in shown units */
  step?: number
  /** step of the slider, in shown units */
  sliderStep?: number
  ariaLabel: string
  width?: number
}): ReactNode {
  const factor = props.factor ?? 1
  const low = props.sliderMin ?? props.min
  const high = props.sliderMax ?? props.max ?? low + 1
  /** the slider's own value while it is being dragged, in base units */
  const [dragged, setDragged] = useState<number | null>(null)
  const onChange = useRef(props.onChange)
  const waiting = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    onChange.current = props.onChange
  })
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
      if (waiting.current !== null) onChange.current(waiting.current)
    },
    []
  )

  const pass = (value: number): void => {
    if (timer.current !== null) {
      waiting.current = value
      return
    }
    onChange.current(value)
    timer.current = setTimeout(() => {
      timer.current = null
      const next = waiting.current
      waiting.current = null
      if (next !== null) pass(next)
      else setDragged(null)
    }, SLIDER_PACE)
  }

  return (
    <div className="flex items-center gap-2" style={{ width: props.width ?? 200 }}>
      <input
        type="range"
        aria-label={props.ariaLabel}
        min={low * factor}
        max={high * factor}
        step={props.sliderStep ?? props.step ?? 1}
        value={(dragged ?? props.value) * factor}
        onChange={(e) => {
          const value = Number(e.target.value) / factor
          setDragged(value)
          pass(value)
        }}
        className="min-w-0 flex-1"
      />
      <NumberInput
        ariaLabel={`${props.ariaLabel}, exact value`}
        value={props.value}
        onChange={props.onChange}
        factor={factor}
        unit={props.unit}
        min={props.min}
        max={props.max}
        step={props.step}
        decimals={props.decimals}
        width={76}
      />
    </div>
  )
}

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string }): ReactNode {
  const id = useId()
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-text">
      <input
        id={id}
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="h-3.5 w-3.5 accent-(--color-accent)"
      />
      {props.label}
    </label>
  )
}

export function Button(props: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'default' | 'ghost'
  disabled?: boolean
  title?: string
  full?: boolean
  small?: boolean
  /** in a dialog: this button has the focus when the dialog opens */
  autoFocus?: boolean
}): ReactNode {
  const variant = props.variant ?? 'default'
  return (
    <button
      type="button"
      title={props.title}
      disabled={props.disabled}
      data-autofocus={props.autoFocus ? '' : undefined}
      onClick={props.onClick}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md border whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        props.small ? 'h-6 px-2 text-[12px]' : 'h-8 px-3',
        props.full && 'w-full',
        variant === 'primary' && 'border-accent bg-accent font-semibold text-accent-ink hover:brightness-110',
        variant === 'default' && 'border-line-strong bg-raised text-text hover:border-muted',
        variant === 'ghost' && 'border-transparent text-muted hover:bg-raised hover:text-text'
      )}
    >
      {props.children}
    </button>
  )
}

export function TextInput(props: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  ariaLabel: string
  onEnter?: () => void
}): ReactNode {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <input
      ref={ref}
      aria-label={props.ariaLabel}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') props.onEnter?.()
      }}
      className="h-7 w-full min-w-0 rounded-md border border-line bg-field px-2 outline-none placeholder:text-faint focus:border-accent"
    />
  )
}

/** Several lines of free text. */
export function TextArea(props: { value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel: string; rows?: number }): ReactNode {
  return (
    <textarea
      aria-label={props.ariaLabel}
      value={props.value}
      placeholder={props.placeholder}
      rows={props.rows ?? 4}
      onChange={(e) => props.onChange(e.target.value)}
      className="w-full min-w-0 resize-y rounded-md border border-line bg-field px-2 py-1.5 leading-snug outline-none placeholder:text-faint focus:border-accent"
    />
  )
}

/** A headline result: the number a step exists to produce. */
export function Stat(props: { label: string; value: ReactNode; sub?: ReactNode }): ReactNode {
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2">
      <div className="text-[11px] tracking-wide text-muted uppercase">{props.label}</div>
      <div className="tabular text-[17px] leading-tight font-semibold text-text">{props.value}</div>
      {props.sub && <div className="tabular mt-0.5 text-[12px] leading-snug text-faint">{props.sub}</div>}
    </div>
  )
}

/** One line of a results list. */
export function Readout(props: { label: string; value: ReactNode; strong?: boolean; title?: string }): ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-3" title={props.title}>
      <span className="text-muted">{props.label}</span>
      <span className={cx('tabular text-right', props.strong ? 'font-semibold text-accent' : 'text-text')}>
        {props.value}
      </span>
    </div>
  )
}

/** How far something is along. `value` runs from 0 to 100; null shows that it is under way without saying how far. */
export function Progress(props: { value: number | null; label: string }): ReactNode {
  const known = props.value !== null
  return (
    <div
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.value ?? undefined}
      className="h-1.5 w-full overflow-hidden rounded-full bg-field"
    >
      <div
        className={cx('h-full rounded-full bg-accent transition-[width] duration-300', !known && 'w-1/3 animate-pulse')}
        style={known ? { width: `${props.value}%` } : undefined}
      />
    </div>
  )
}
