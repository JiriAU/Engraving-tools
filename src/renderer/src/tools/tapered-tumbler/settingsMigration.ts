/** The version the saved settings are written with. */
export const SETTINGS_VERSION = 2

/**
 * Bring settings saved by an older version up to date. Version 1 had a
 * "simple wrap" where the pattern is now; its two margins carry over and the
 * rest of the pattern settings start from their defaults.
 */
export function migrateSettings(saved: unknown, version: number): unknown {
  if (version >= 2 || !saved || typeof saved !== 'object') return saved
  const { wrap, ...rest } = saved as Record<string, unknown>
  const out: Record<string, unknown> = { ...rest }
  if (out.variant === 'wrap') out.variant = 'pattern'
  const old = wrap as { top?: unknown; bottom?: unknown } | undefined
  const margins: Record<string, number> = {}
  if (typeof old?.top === 'number') margins.top = old.top
  if (typeof old?.bottom === 'number') margins.bottom = old.bottom
  if (Object.keys(margins).length > 0) out.pattern = margins
  return out
}
