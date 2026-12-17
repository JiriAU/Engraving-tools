import { describe, expect, it } from 'vitest'
import { SETTINGS_VERSION, migrateSettings } from '../src/renderer/src/tools/tapered-tumbler/settingsMigration'

describe('saved settings', () => {
  it('turns a saved simple wrap into a pattern and keeps its margins', () => {
    const saved = {
      units: 'in',
      variant: 'wrap',
      logo: { width: 60, height: 60, top: 40, mapping: 'level', lockAspect: true },
      wrap: { top: 22, bottom: 8, fit: 0.4 },
      continuous: { top: 15, bottom: 15, mapping: 'conformal', trueAt: 0.5, seamAdjust: 0 }
    }
    const out = migrateSettings(saved, 1) as Record<string, unknown>
    expect(out.variant).toBe('pattern')
    expect(out.pattern).toEqual({ top: 22, bottom: 8 })
    expect('wrap' in out).toBe(false)
    expect(out.units).toBe('in')
    expect(out.logo).toEqual(saved.logo)
    expect(out.continuous).toEqual(saved.continuous)
    // the saved object itself is not changed
    expect(saved.variant).toBe('wrap')
  })

  it('keeps the other design types as they were', () => {
    expect((migrateSettings({ variant: 'logo', wrap: { top: 5, bottom: 5, fit: 1 } }, 1) as Record<string, unknown>).variant).toBe('logo')
    expect((migrateSettings({ variant: 'continuous' }, 1) as Record<string, unknown>).pattern).toBeUndefined()
  })

  it('leaves current settings and unreadable ones alone', () => {
    const current = { variant: 'pattern', pattern: { top: 3 }, wrap: 'kept as it is' }
    expect(migrateSettings(current, SETTINGS_VERSION)).toBe(current)
    expect(migrateSettings(null, 1)).toBeNull()
    expect(migrateSettings('text', 1)).toBe('text')
  })
})
