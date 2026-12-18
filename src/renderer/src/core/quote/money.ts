/** Writing amounts of money in the user's currency. */

/** The smallest amount a currency is written in: 0.01 for dollars and euros, 1 for yen. */
export function smallestAmount(currency: string): number {
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    return 10 ** -digits
  } catch {
    return 0.01
  }
}

/** Round to a step, which is a whole number of smallest amounts. */
export function roundMoney(value: number, step: number, up = false): number {
  if (!(step > 0) || !Number.isFinite(value)) return value
  const steps = up ? Math.ceil(value / step - 1e-9) : Math.round(value / step + 1e-9)
  // the product can carry dust like 0.30000000000000004
  return Number((steps * step).toFixed(6))
}

/** An amount as it is written where the app runs: "$1,234.50", "1 234,50 Kč". */
export function formatMoney(amount: number, currency: string, locale?: string): string {
  const value = Number.isFinite(amount) ? amount : 0
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value)
  } catch {
    return `${currency} ${value.toFixed(2)}`
  }
}

/** Whether the code is a currency amounts can be written in. */
export function isCurrency(code: string): boolean {
  if (!/^[A-Za-z]{3}$/.test(code)) return false
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code })
    return true
  } catch {
    return false
  }
}

/** Currencies to choose from, the usual ones first. */
export function currencies(): string[] {
  const usual = ['AUD', 'USD', 'EUR', 'GBP', 'NZD', 'CAD', 'CZK']
  let all: string[] = []
  try {
    all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency') ?? []
  } catch {
    all = []
  }
  return [...usual, ...all.filter((c) => !usual.includes(c))]
}
