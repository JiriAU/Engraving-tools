/**
 * The length unit for the whole app. It is stored with the tumbler tool's
 * settings, where it was first needed, and chosen in the Settings window;
 * every tool reads it here so there is one unit, not one per tool.
 */

import { useSettings } from '../tools/tapered-tumbler/store'
import { type UnitInfo, unitInfo } from '../tools/tapered-tumbler/units'

export type { UnitInfo }
export type LengthUnit = 'mm' | 'in'

export function useAppUnits(): UnitInfo & { units: LengthUnit } {
  const units = useSettings((s) => s.units)
  return { ...unitInfo(units), units }
}
