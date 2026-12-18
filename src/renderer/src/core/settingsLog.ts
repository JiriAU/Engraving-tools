/**
 * The settings log: a notebook of laser settings that were tried, what they
 * were tried on, and how it came out. Failed tests are kept too, so they are
 * not repeated.
 */

export type LogJob = 'engrave' | 'score' | 'cut'
export type LogRotary = 'none' | 'chuck' | 'roller'
export type LogResult = 'worked' | 'usable' | 'failed'

export interface LogEntry {
  id: string
  /** what was made: "Black 20 oz tumbler", "Slate coaster" */
  item: string
  material: string
  /** the laser module used: "20 W diode", "2 W infrared" */
  module: string
  job: LogJob
  /** percent */
  power: number
  /** mm per second */
  speed: number
  /** lines per cm; only means something for engraving */
  linesPerCm: number
  passes: number
  rotary: LogRotary
  result: LogResult
  notes: string
  /** a small copy of a photo of the result, as a data URL, or an empty string */
  photo: string
  /** ISO timestamps */
  created: string
  updated: string
}

export type LogDraft = Omit<LogEntry, 'id' | 'created' | 'updated'>

export const EMPTY_DRAFT: LogDraft = {
  item: '',
  material: '',
  module: '',
  job: 'engrave',
  power: 50,
  speed: 100,
  linesPerCm: 100,
  passes: 1,
  rotary: 'none',
  result: 'worked',
  notes: '',
  photo: ''
}

const JOBS: LogJob[] = ['engrave', 'score', 'cut']
const ROTARIES: LogRotary[] = ['none', 'chuck', 'roller']
const RESULTS: LogResult[] = ['worked', 'usable', 'failed']

function text(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function number(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function pick<T extends string>(v: unknown, allowed: T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback
}

/** One entry from untrusted data, or null when it has no id or no name to show. */
function readEntry(v: unknown): LogEntry | null {
  const e = v as Partial<LogEntry> | null
  if (!e || typeof e.id !== 'string' || e.id === '') return null
  const item = text(e.item).trim()
  if (item === '') return null
  const photo = text(e.photo)
  return {
    id: e.id,
    item,
    material: text(e.material),
    module: text(e.module),
    job: pick(e.job, JOBS, 'engrave'),
    power: number(e.power, EMPTY_DRAFT.power),
    speed: number(e.speed, EMPTY_DRAFT.speed),
    linesPerCm: number(e.linesPerCm, EMPTY_DRAFT.linesPerCm),
    passes: Math.max(1, Math.round(number(e.passes, 1))),
    rotary: pick(e.rotary, ROTARIES, 'none'),
    result: pick(e.result, RESULTS, 'worked'),
    notes: text(e.notes),
    // only pictures embedded in the log are shown; anything else is dropped
    photo: photo.startsWith('data:image/') ? photo : '',
    created: text(e.created),
    updated: text(e.updated) || text(e.created)
  }
}

/** Read a log file. Broken entries are dropped; a broken file gives an empty log. */
export function parseLog(source: string | null): LogEntry[] {
  if (!source) return []
  try {
    const parsed = JSON.parse(source) as { entries?: unknown[] }
    if (!Array.isArray(parsed.entries)) return []
    return sortLog(parsed.entries.map(readEntry).filter((e): e is LogEntry => e !== null))
  } catch {
    return []
  }
}

export function serializeLog(entries: LogEntry[]): string {
  return JSON.stringify({ version: 1, kind: 'engraving-tools-settings-log', entries }, null, 2)
}

/** Newest first. */
export function sortLog(entries: LogEntry[]): LogEntry[] {
  return [...entries].sort((a, b) => b.updated.localeCompare(a.updated) || a.item.localeCompare(b.item))
}

/** Add a new entry (id null) or replace an existing one. `now` is an ISO timestamp. */
export function saveEntry(entries: LogEntry[], id: string | null, draft: LogDraft, newId: string, now: string): LogEntry[] {
  const clean = { ...draft, item: draft.item.trim(), material: draft.material.trim(), module: draft.module.trim(), passes: Math.max(1, Math.round(draft.passes)) }
  const existing = id ? entries.find((e) => e.id === id) : undefined
  const next = existing
    ? entries.map((e) => (e === existing ? { ...clean, id: existing.id, created: existing.created, updated: now } : e))
    : [...entries, { ...clean, id: newId, created: now, updated: now }]
  return sortLog(next)
}

/**
 * Bring another log into this one, for restoring a backup or moving to another
 * computer. Entries are matched by id; of two versions the one changed last is
 * kept, so importing an old backup never undoes newer edits.
 */
export function mergeLogs(mine: LogEntry[], theirs: LogEntry[]): { entries: LogEntry[]; added: number; updated: number } {
  const byId = new Map(mine.map((e) => [e.id, e]))
  let added = 0
  let updated = 0
  for (const e of theirs) {
    const have = byId.get(e.id)
    if (!have) {
      byId.set(e.id, e)
      added++
    } else if (e.updated > have.updated) {
      byId.set(e.id, e)
      updated++
    }
  }
  return { entries: sortLog([...byId.values()]), added, updated }
}

/** Entries that contain every word of the query, in any of their text fields. Case is ignored. */
export function searchLog(entries: LogEntry[], query: string): LogEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return entries
  return entries.filter((e) => {
    const hay = [e.item, e.material, e.module, e.notes, e.job, e.rotary === 'none' ? '' : e.rotary, RESULT_LABEL[e.result]].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

export const RESULT_LABEL: Record<LogResult, string> = { worked: 'Worked', usable: 'So-so', failed: 'Failed' }
export const JOB_LABEL: Record<LogJob, string> = { engrave: 'Engrave', score: 'Score', cut: 'Cut' }

/** The settings on one line: "60% · 120 mm/s · 100 lines/cm · 2 passes". */
export function describeSettings(e: Pick<LogEntry, 'job' | 'power' | 'speed' | 'linesPerCm' | 'passes'>): string {
  const n = (v: number): string => String(+v.toFixed(1))
  const parts = [`${n(e.power)}%`, `${n(e.speed)} mm/s`]
  if (e.job === 'engrave') parts.push(`${n(e.linesPerCm)} lines/cm`)
  parts.push(e.passes === 1 ? '1 pass' : `${e.passes} passes`)
  return parts.join(' · ')
}
