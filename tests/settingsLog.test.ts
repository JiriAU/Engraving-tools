import { describe, expect, it } from 'vitest'
import { EMPTY_DRAFT, type LogDraft, describeSettings, mergeLogs, parseLog, saveEntry, searchLog, serializeLog } from '../src/renderer/src/core/settingsLog'

const tumbler: LogDraft = { ...EMPTY_DRAFT, item: ' Black 20 oz tumbler ', material: 'Powder coat', module: '20 W diode', power: 60, speed: 120, rotary: 'roller', notes: 'Clean edges' }
const slate: LogDraft = { ...EMPTY_DRAFT, item: 'Slate coaster', material: 'Slate', power: 35, speed: 200, linesPerCm: 120, result: 'failed', notes: 'Too hot, went grey' }
const ply: LogDraft = { ...EMPTY_DRAFT, item: 'Ply offcut', material: 'Birch ply 3 mm', job: 'cut', power: 100, speed: 8, passes: 2 }

function sample() {
  let log = saveEntry([], null, tumbler, 'a', '2026-12-01T10:00:00.000Z')
  log = saveEntry(log, null, slate, 'b', '2026-12-02T10:00:00.000Z')
  log = saveEntry(log, null, ply, 'c', '2026-12-03T10:00:00.000Z')
  return log
}

describe('settings log', () => {
  it('adds entries newest first and tidies what was typed', () => {
    const log = sample()
    expect(log.map((e) => e.id)).toEqual(['c', 'b', 'a'])
    expect(log[2].item).toBe('Black 20 oz tumbler')
    expect(log[2].created).toBe(log[2].updated)
  })

  it('edits an entry in place, keeping when it was first made', () => {
    const log = saveEntry(sample(), 'a', { ...tumbler, power: 65 }, 'unused', '2026-12-05T10:00:00.000Z')
    expect(log).toHaveLength(3)
    expect(log[0]).toMatchObject({ id: 'a', power: 65, created: '2026-12-01T10:00:00.000Z', updated: '2026-12-05T10:00:00.000Z' })
  })

  it('survives a round trip through its file', () => {
    const log = sample()
    expect(parseLog(serializeLog(log))).toEqual(log)
  })

  it('reads nothing from a missing or broken file and repairs odd entries', () => {
    expect(parseLog(null)).toEqual([])
    expect(parseLog('{{')).toEqual([])
    expect(parseLog('{"entries": "no"}')).toEqual([])
    const odd = JSON.stringify({
      entries: [
        { id: 'x', item: 'Mug', job: 'melt', power: 'hot', passes: 0, result: 'great', photo: 'https://example.com/a.jpg', created: '2026-01-01' },
        { id: 'y', item: '   ' },
        { item: 'No id' },
        null
      ]
    })
    const [mug, ...rest] = parseLog(odd)
    expect(rest).toEqual([])
    expect(mug).toMatchObject({ id: 'x', item: 'Mug', job: 'engrave', power: 50, passes: 1, result: 'worked', photo: '', updated: '2026-01-01' })
  })

  it('finds entries by any word, in any field, whatever the case', () => {
    const log = sample()
    expect(searchLog(log, '').length).toBe(3)
    expect(searchLog(log, 'SLATE').map((e) => e.id)).toEqual(['b'])
    expect(searchLog(log, 'roller diode').map((e) => e.id)).toEqual(['a'])
    expect(searchLog(log, 'failed').map((e) => e.id)).toEqual(['b'])
    expect(searchLog(log, 'cut ply').map((e) => e.id)).toEqual(['c'])
    expect(searchLog(log, 'slate roller')).toEqual([])
  })

  it('merges an imported log, keeping whichever version changed last', () => {
    const mine = saveEntry(sample(), 'a', { ...tumbler, power: 65 }, '', '2026-12-05T10:00:00.000Z')
    const backup = [...sample(), ...saveEntry([], null, { ...EMPTY_DRAFT, item: 'Leather tag' }, 'd', '2026-11-01T10:00:00.000Z')]
    const merged = mergeLogs(mine, backup)
    expect(merged.added).toBe(1)
    expect(merged.updated).toBe(0)
    expect(merged.entries).toHaveLength(4)
    expect(merged.entries.find((e) => e.id === 'a')?.power).toBe(65)
    // and the other way round, the newer edit comes in
    const other = mergeLogs(backup, mine)
    expect(other.updated).toBe(1)
    expect(other.entries.find((e) => e.id === 'a')?.power).toBe(65)
  })

  it('describes settings on one line, without lines per cm for cuts', () => {
    expect(describeSettings({ ...tumbler })).toBe('60% · 120 mm/s · 100 lines/cm · 1 pass')
    expect(describeSettings({ ...ply })).toBe('100% · 8 mm/s · 2 passes')
  })
})
