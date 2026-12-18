/** Reading and writing the price list and the saved quotes. What is read is checked piece by piece: a file may be old or edited by hand. */

import { normalizeColor } from '../svg/laser'
import { SAMPLES_KEPT, usualJob } from './time'
import {
  type ArtworkLayer,
  type ArtworkMeasure,
  BLANK_DRAFT,
  type ExtraLine,
  type LaserStep,
  type LayerJob,
  type LayerKind,
  type MaterialLine,
  type PriceList,
  type PricedMaterial,
  type QuoteDraft,
  RATE_DEFAULTS,
  type Rates,
  STEP_DEFAULTS,
  type SavedQuote,
  type TimingSample
} from './types'

function record(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function text(v: unknown, most = 200): string {
  return typeof v === 'string' ? v.slice(0, most) : ''
}

/** A number that is at least `least`, or the fallback. */
function number(v: unknown, fallback: number, least = 0, most = 1e9): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= least ? Math.min(v, most) : fallback
}

function list(v: unknown, most: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, most) : []
}

function readMaterial(v: unknown): PricedMaterial | null {
  const m = record(v)
  if (!m || typeof m.id !== 'string' || m.id === '') return null
  const name = text(m.name).trim()
  if (name === '') return null
  const kind = m.kind === 'piece' ? 'piece' : 'sheet'
  const width = number(m.width, 0)
  const height = number(m.height, 0)
  if (kind === 'sheet' && !(width > 0 && height > 0)) return null
  return { id: m.id, name, kind, price: number(m.price, 0), width, height }
}

function readRates(v: unknown): Rates {
  const r = record(v) ?? {}
  return {
    machine: number(r.machine, RATE_DEFAULTS.machine),
    labour: number(r.labour, RATE_DEFAULTS.labour),
    minimum: number(r.minimum, RATE_DEFAULTS.minimum),
    markup: number(r.markup, RATE_DEFAULTS.markup, 0, 1000),
    roundTo: number(r.roundTo, RATE_DEFAULTS.roundTo)
  }
}

function readSample(v: unknown): TimingSample | null {
  const s = record(v)
  if (!s) return null
  const raw = number(s.raw, 0)
  const actual = number(s.actual, 0)
  return raw > 0 && actual > 0 ? { raw, actual } : null
}

function byName(a: PricedMaterial, b: PricedMaterial): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
}

/** Read the price list file. A broken file gives an empty list with the first rates. */
export function parsePrices(json: string | null): PriceList {
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = json ? record(JSON.parse(json)) : null
  } catch {
    parsed = null
  }
  if (!parsed) return { materials: [], rates: { ...RATE_DEFAULTS }, timing: [] }
  const seen = new Set<string>()
  const materials: PricedMaterial[] = []
  for (const m of list(parsed.materials, 2000).map(readMaterial)) {
    if (!m || seen.has(m.id)) continue
    seen.add(m.id)
    materials.push(m)
  }
  return {
    materials: materials.sort(byName),
    rates: readRates(parsed.rates),
    timing: list(parsed.timing, 200)
      .map(readSample)
      .filter((s): s is TimingSample => s !== null)
      .slice(-SAMPLES_KEPT)
  }
}

export function serializePrices(prices: PriceList): string {
  return JSON.stringify({ version: 1, materials: prices.materials, rates: prices.rates, timing: prices.timing }, null, 2)
}

/** Add a material, or change the one with the same id. The list stays sorted by name. */
export function putMaterial(materials: PricedMaterial[], material: PricedMaterial): PricedMaterial[] {
  const clean = { ...material, name: material.name.trim() }
  return [...materials.filter((m) => m.id !== clean.id), clean].sort(byName)
}

function readMaterialLine(v: unknown): MaterialLine | null {
  const l = record(v)
  if (!l || typeof l.id !== 'string' || l.id === '') return null
  return {
    id: l.id,
    materialId: text(l.materialId),
    name: text(l.name),
    width: number(l.width, 0),
    height: number(l.height, 0),
    count: number(l.count, 1)
  }
}

function readExtra(v: unknown): ExtraLine | null {
  const e = record(v)
  if (!e || typeof e.id !== 'string' || e.id === '') return null
  return { id: e.id, label: text(e.label), amount: number(e.amount, 0), per: e.per === 'job' ? 'job' : 'item' }
}

const KINDS: LayerKind[] = ['fill', 'line', 'image']
const JOBS: LayerJob[] = ['engrave', 'score', 'cut', 'ignore']

function readLayer(v: unknown): ArtworkLayer | null {
  const l = record(v)
  if (!l || !KINDS.includes(l.kind as LayerKind)) return null
  const kind = l.kind as LayerKind
  const color = kind === 'image' ? '' : normalizeColor(text(l.color, 40))
  const job = JOBS.includes(l.job as LayerJob) ? (l.job as LayerJob) : usualJob(kind, color)
  // lines are not engraved and fills are not cut: a job that does not fit the kind falls back to the usual one
  const fits = kind === 'line' ? job !== 'engrave' : job === 'engrave' || job === 'ignore'
  return { color, kind, length: number(l.length, 0), swept: number(l.swept, 0), job: fits ? job : usualJob(kind, color) }
}

function readArtwork(v: unknown): ArtworkMeasure | null {
  const a = record(v)
  if (!a) return null
  const layers = list(a.layers, 200)
    .map(readLayer)
    .filter((l): l is ArtworkLayer => l !== null)
  return { name: text(a.name), width: number(a.width, 0), height: number(a.height, 0), layers }
}

function readStep(v: unknown, fallback: LaserStep): LaserStep {
  const s = record(v) ?? {}
  return { speed: number(s.speed, fallback.speed, 0.01, 100000), passes: Math.round(number(s.passes, fallback.passes, 1, 100)) }
}

/** A quote from untrusted data. Whatever is missing or makes no sense is as in a blank quote. */
export function readDraft(v: unknown): QuoteDraft {
  const d = record(v) ?? {}
  const steps = record(d.steps) ?? {}
  const engrave = record(steps.engrave) ?? {}
  return {
    title: text(d.title),
    customer: text(d.customer),
    reference: text(d.reference, 60),
    notes: text(d.notes, 4000),
    quantity: Math.round(number(d.quantity, BLANK_DRAFT.quantity, 1, 1e6)),
    perRun: Math.round(number(d.perRun, BLANK_DRAFT.perRun, 1, 1e6)),
    materials: list(d.materials, 20)
      .map(readMaterialLine)
      .filter((l): l is MaterialLine => l !== null),
    waste: number(d.waste, 0, 0, 500),
    wholeSheets: d.wholeSheets === true,
    timeSource: d.timeSource === 'artwork' ? 'artwork' : 'typed',
    runSeconds: number(d.runSeconds, 0, 0, 1e7),
    artwork: readArtwork(d.artwork),
    steps: {
      engrave: { ...readStep(engrave, STEP_DEFAULTS.engrave), linesPerCm: number(engrave.linesPerCm, STEP_DEFAULTS.engrave.linesPerCm, 1, 2000) },
      score: readStep(steps.score, STEP_DEFAULTS.score),
      cut: readStep(steps.cut, STEP_DEFAULTS.cut)
    },
    setupMinutes: number(d.setupMinutes, 0, 0, 1e6),
    handlingMinutes: number(d.handlingMinutes, 0, 0, 1e6),
    extras: list(d.extras, 20)
      .map(readExtra)
      .filter((e): e is ExtraLine => e !== null),
    markupKind: d.markupKind === 'margin' ? 'margin' : 'markup',
    markup: number(d.markup, BLANK_DRAFT.markup, 0, 1000),
    ladder: text(d.ladder, 80)
  }
}

/** Whether two quotes say the same. */
export function sameDraft(a: QuoteDraft, b: QuoteDraft): boolean {
  return JSON.stringify(readDraft(a)) === JSON.stringify(readDraft(b))
}

function readSaved(v: unknown): SavedQuote | null {
  const q = record(v)
  if (!q || typeof q.id !== 'string' || q.id === '') return null
  const created = text(q.created, 40)
  return {
    id: q.id,
    draft: readDraft(q.draft),
    total: number(q.total, 0),
    each: number(q.each, 0),
    currency: text(q.currency, 3),
    created,
    updated: text(q.updated, 40) || created
  }
}

/** Read the file of saved quotes, the one changed last first. A broken file gives an empty list. */
export function parseQuotes(json: string | null): SavedQuote[] {
  if (!json) return []
  try {
    const parsed = record(JSON.parse(json))
    const seen = new Set<string>()
    const quotes: SavedQuote[] = []
    for (const q of list(parsed?.quotes, 5000).map(readSaved)) {
      if (!q || seen.has(q.id)) continue
      seen.add(q.id)
      quotes.push(q)
    }
    return quotes.sort((a, b) => b.updated.localeCompare(a.updated))
  } catch {
    return []
  }
}

export function serializeQuotes(quotes: SavedQuote[]): string {
  return JSON.stringify({ version: 1, quotes }, null, 2)
}

/** Add a quote, or replace the one with the same id. The one changed last comes first. */
export function putQuote(quotes: SavedQuote[], quote: SavedQuote): SavedQuote[] {
  return [quote, ...quotes.filter((q) => q.id !== quote.id)].sort((a, b) => b.updated.localeCompare(a.updated))
}

/** What a quote is called in a list and in a file name. */
export function quoteName(draft: QuoteDraft): string {
  return [draft.reference.trim(), draft.title.trim(), draft.customer.trim()].filter(Boolean).join(' · ') || 'Quote without a name'
}
