/** SVG user units are CSS pixels: 96 per inch. */
export const PX_PER_INCH = 96
export const MM_PER_INCH = 25.4

const UNIT_TO_PX: Record<string, number> = {
  '': 1,
  px: 1,
  pt: PX_PER_INCH / 72,
  pc: 16,
  mm: PX_PER_INCH / MM_PER_INCH,
  cm: PX_PER_INCH / 2.54,
  in: PX_PER_INCH,
  q: PX_PER_INCH / MM_PER_INCH / 4
}

export interface Length {
  value: number
  unit: string
}

export function parseLength(text: string | undefined): Length | null {
  if (text === undefined) return null
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(text)
  if (!m) return null
  return { value: Number(m[1]), unit: m[2].toLowerCase() }
}

/** A length in user units. Relative units (%, em) cannot be resolved and return the fallback. */
export function lengthToPx(text: string | undefined, fallback = 0): number {
  const len = parseLength(text)
  if (!len) return fallback
  const f = UNIT_TO_PX[len.unit]
  return f === undefined ? fallback : len.value * f
}

/** Millimetres for a length with a physical unit; null for px, unitless and relative lengths. */
export function lengthToMm(text: string | undefined): number | null {
  const len = parseLength(text)
  if (!len) return null
  if (len.unit === '' || len.unit === 'px' || UNIT_TO_PX[len.unit] === undefined) return null
  return (len.value * UNIT_TO_PX[len.unit] * MM_PER_INCH) / PX_PER_INCH
}

export function mmToInch(mm: number): number {
  return mm / MM_PER_INCH
}

export function inchToMm(inch: number): number {
  return inch * MM_PER_INCH
}
