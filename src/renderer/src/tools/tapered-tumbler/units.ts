import { useSettings } from './store'

export interface UnitInfo {
  /** unit label */
  unit: string
  /** multiply millimetres by this to get the shown value */
  factor: number
  /** decimals for typed values */
  decimals: number
  /** step for the arrow keys, in shown units */
  step: number
  /** format a length in millimetres with its unit */
  fmt(mm: number, decimals?: number): string
  /** format without the unit */
  num(mm: number, decimals?: number): string
}

export function unitInfo(units: 'mm' | 'in'): UnitInfo {
  const inch = units === 'in'
  const factor = inch ? 1 / 25.4 : 1
  const decimals = inch ? 3 : 2
  const num = (mm: number, d = inch ? 3 : 1): string =>
    Number.isFinite(mm) ? (mm * factor).toFixed(d) : '–'
  return {
    unit: inch ? 'in' : 'mm',
    factor,
    decimals,
    step: inch ? 0.05 : 1,
    num,
    fmt: (mm, d) => `${num(mm, d)} ${inch ? 'in' : 'mm'}`
  }
}

export function useUnits(): UnitInfo {
  return unitInfo(useSettings((s) => s.units))
}

export function degrees(rad: number, decimals = 2): string {
  return `${((rad * 180) / Math.PI).toFixed(decimals)}°`
}
