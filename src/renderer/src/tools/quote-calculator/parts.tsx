import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { type Money, formatDuration, formatMoney, parseDuration } from '../../core/quote'
import { NumberInput } from '../../ui/controls'
import { useQuoteSettings } from './store'

export interface MoneyWords extends Money {
  /** the currency's sign where the app runs: "$", "A$", "Kč" */
  symbol: string
  locale: string
  /** an amount in full: "$1,234.50" */
  fmt(amount: number): string
}

/** How money is written, from the app's settings. */
export function useMoney(): MoneyWords {
  const currency = useQuoteSettings((s) => s.currency)
  const taxName = useQuoteSettings((s) => s.taxName)
  const taxRate = useQuoteSettings((s) => s.taxRate)
  return useMemo(() => {
    const locale = navigator.language
    let symbol = currency
    try {
      symbol =
        new Intl.NumberFormat(locale, { style: 'currency', currency })
          .formatToParts(0)
          .find((p) => p.type === 'currency')?.value ?? currency
    } catch {
      symbol = currency
    }
    return { currency, taxName, taxRate, symbol, locale, fmt: (amount) => formatMoney(amount, currency, locale) }
  }, [currency, taxName, taxRate])
}

/** A field for an amount of money. */
export function MoneyInput(props: { value: number; onChange: (value: number) => void; ariaLabel: string; unit: string; width?: number }): ReactNode {
  return <NumberInput ariaLabel={props.ariaLabel} value={props.value} onChange={props.onChange} unit={props.unit} min={0} decimals={2} step={1} width={props.width ?? 118} />
}

/**
 * A field for a length of time. It takes what laser software shows ("12:30",
 * "1:02:30"), plain minutes ("12.5") and words ("1h 5m"), on blur or Enter;
 * anything else is given up and the field shows what it held.
 */
export function DurationInput(props: { value: number; onChange: (seconds: number) => void; ariaLabel: string; width?: number }): ReactNode {
  const shown = formatDuration(props.value)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  const givenUp = useRef(false)
  useEffect(() => {
    if (!editing) setText(shown)
  }, [shown, editing])

  const commit = (raw: string): void => {
    const seconds = parseDuration(raw)
    if (seconds === null) {
      setText(shown)
      return
    }
    props.onChange(seconds)
    setText(formatDuration(seconds))
  }

  return (
    <div className="flex h-7 items-center rounded-md border border-line bg-field focus-within:border-accent" style={{ width: props.width ?? 104 }}>
      <input
        aria-label={props.ariaLabel}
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
            e.preventDefault()
            givenUp.current = true
            e.currentTarget.blur()
          }
        }}
      />
    </div>
  )
}

/** A small heading inside a section. */
export function Sub(props: { children: ReactNode }): ReactNode {
  return <div className="mt-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{props.children}</div>
}
