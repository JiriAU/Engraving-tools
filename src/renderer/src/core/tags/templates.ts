/**
 * Saved tag designs, so a regular product is one click. A template holds the
 * whole design with its font, logo and own outline. The list of names is not
 * part of it. Kept in a file of its own in the user data folder.
 */

import type { QrEngrave } from '../qr/outline'
import type { TagShapeKind } from './shapes'
import { type BorderKind, type HoleLayout, type LinePath, type Place, TAG_DEFAULTS, type TagDesign, type TagExtra, type TagLine } from './tag'

/** A drawing the design needs, kept as the text of its SVG file. */
export interface TagAsset {
  name: string
  svg: string
}

export interface TagTemplate {
  id: string
  name: string
  design: TagDesign
  fontId: string
  fontLabel: string
  logo: TagAsset | null
  outline: TagAsset | null
}

/** Drawings larger than this are not kept with a design: the settings would grow too big. */
export const MAX_ASSET_CHARS = 400_000

const SHAPES: TagShapeKind[] = ['rect', 'rounded', 'circle', 'oval', 'shield', 'bone', 'outline']
const BORDERS: BorderKind[] = ['none', 'line', 'band']
const HOLES: HoleLayout[] = ['none', 'top', 'top2', 'sides', 'corners']
const PLACES: Place[] = ['left', 'right', 'top', 'bottom', 'centre']
const PATHS: LinePath[] = ['straight', 'arcTop', 'arcBottom']
const ENGRAVES: QrEngrave[] = ['squares', 'background']

type Loose = Record<string, unknown>
const obj = (v: unknown): Loose => (typeof v === 'object' && v !== null ? (v as Loose) : {})
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback)
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const pick = <T extends string>(v: unknown, all: T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback)

function extra(v: unknown, d: TagExtra): TagExtra {
  const o = obj(v)
  return { on: bool(o.on, d.on), size: num(o.size, d.size), place: pick(o.place, PLACES, d.place), dx: num(o.dx, d.dx), dy: num(o.dy, d.dy) }
}

/** A design read from a file or from saved settings, with anything missing or odd replaced by the default. */
export function normalizeDesign(value: unknown): TagDesign {
  const o = obj(value)
  const d = TAG_DEFAULTS
  const shape = obj(o.shape)
  const given = Array.isArray(o.lines) ? o.lines : []
  const lines: TagLine[] = d.lines.map((def, i) => {
    const l = obj(given[i])
    return i < given.length ? { text: str(l.text, ''), height: num(l.height, def.height), path: pick(l.path, PATHS, def.path) } : { ...def }
  })
  const qr = obj(o.qr)
  const numbering = obj(o.numbering)
  return {
    shape: {
      kind: pick(shape.kind, SHAPES, d.shape.kind),
      width: num(shape.width, d.shape.width),
      height: num(shape.height, d.shape.height),
      radius: num(shape.radius, d.shape.radius)
    },
    border: pick(o.border, BORDERS, d.border),
    borderInset: num(o.borderInset, d.borderInset),
    borderWidth: num(o.borderWidth, d.borderWidth),
    holes: pick(o.holes, HOLES, d.holes),
    holeDiameter: num(o.holeDiameter, d.holeDiameter),
    holeEdge: num(o.holeEdge, d.holeEdge),
    margin: num(o.margin, d.margin),
    lines,
    lineGap: num(o.lineGap, d.lineGap),
    textDx: num(o.textDx, d.textDx),
    textDy: num(o.textDy, d.textDy),
    qr: { ...extra(qr, d.qr), content: str(qr.content, d.qr.content), engrave: pick(qr.engrave, ENGRAVES, d.qr.engrave) },
    logo: extra(o.logo, d.logo),
    numbering: { start: num(numbering.start, d.numbering.start), digits: num(numbering.digits, d.numbering.digits) },
    cut: bool(o.cut, d.cut)
  }
}

export function normalizeAsset(value: unknown): TagAsset | null {
  const o = obj(value)
  return typeof o.svg === 'string' && o.svg !== '' && o.svg.length <= MAX_ASSET_CHARS ? { name: str(o.name, 'drawing.svg'), svg: o.svg } : null
}

/** The saved templates from their file's text. A missing or damaged file gives an empty list. */
export function parseTemplates(text: string | null): TagTemplate[] {
  if (!text) return []
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return []
  }
  const list = Array.isArray(obj(data).templates) ? (obj(data).templates as unknown[]) : []
  const out: TagTemplate[] = []
  for (const item of list) {
    const t = obj(item)
    if (typeof t.id !== 'string' || typeof t.name !== 'string' || t.name.trim() === '') continue
    out.push({
      id: t.id,
      name: t.name.trim(),
      design: normalizeDesign(t.design),
      fontId: str(t.fontId, ''),
      fontLabel: str(t.fontLabel, ''),
      logo: normalizeAsset(t.logo),
      outline: normalizeAsset(t.outline)
    })
  }
  return sortTemplates(out)
}

export function serializeTemplates(templates: TagTemplate[]): string {
  return JSON.stringify({ version: 1, templates }, null, 2)
}

function sortTemplates(templates: TagTemplate[]): TagTemplate[] {
  return [...templates].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** Add a template, or replace the one of the same name (capitals do not count). */
export function upsertTemplate(templates: TagTemplate[], entry: Omit<TagTemplate, 'id'>, newId: string): TagTemplate[] {
  const name = entry.name.trim()
  const same = templates.find((t) => t.name.toLowerCase() === name.toLowerCase())
  const rest = templates.filter((t) => t !== same)
  return sortTemplates([...rest, { ...entry, name, id: same?.id ?? newId }])
}
