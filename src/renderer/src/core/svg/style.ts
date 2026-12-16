/**
 * A small CSS cascade for SVG artwork: presentation attributes, <style> rules
 * with simple selectors (tag, .class, #id and combinations), and inline style.
 * That covers what Illustrator, Inkscape, Affinity and CorelDRAW export.
 */

import type { SvgNode } from './types'

export type StyleMap = Record<string, string>

interface Compound {
  tag: string | null
  id: string | null
  classes: string[]
}

export interface CssRule {
  selector: Compound
  specificity: number
  order: number
  decls: StyleMap
}

/** Properties that pass from parent to child. */
const INHERITED = new Set([
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'visibility',
  'color'
])

/** Properties read from attributes as well as from CSS. */
const PRESENTATION = [...INHERITED, 'opacity', 'display', 'clip-path', 'mask', 'filter']

export function parseDeclarations(text: string): StyleMap {
  const out: StyleMap = {}
  for (const part of text.split(';')) {
    const i = part.indexOf(':')
    if (i < 0) continue
    const name = part.slice(0, i).trim().toLowerCase()
    const value = part
      .slice(i + 1)
      .replace(/!important/i, '')
      .trim()
    if (name && value) out[name] = value
  }
  return out
}

function parseCompound(text: string): Compound | null {
  // Only the last compound of a selector is matched, e.g. "g .cls-1" matches as ".cls-1".
  const parts = text.trim().split(/[\s>+~]+/)
  const last = parts[parts.length - 1]
  if (!last || /[[:]/.test(last)) return null
  const compound: Compound = { tag: null, id: null, classes: [] }
  const re = /([#.]?)([\w-]+|\*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(last))) {
    if (m[1] === '#') compound.id = m[2]
    else if (m[1] === '.') compound.classes.push(m[2])
    else if (m[2] !== '*') compound.tag = m[2].toLowerCase()
  }
  return compound
}

export function parseCss(text: string, startOrder = 0): CssRule[] {
  const clean = text
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--|-->/g, '')
  const rules: CssRule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  let order = startOrder
  while ((m = re.exec(clean))) {
    const selectorText = m[1].trim()
    if (selectorText.startsWith('@')) continue
    const decls = parseDeclarations(m[2])
    for (const sel of selectorText.split(',')) {
      const selector = parseCompound(sel)
      if (!selector) continue
      const specificity = (selector.id ? 100 : 0) + selector.classes.length * 10 + (selector.tag ? 1 : 0)
      rules.push({ selector, specificity, order: order++, decls })
    }
  }
  return rules
}

function matches(node: SvgNode, sel: Compound): boolean {
  if (sel.tag && sel.tag !== node.tag) return false
  if (sel.id && sel.id !== node.attrs.id) return false
  if (sel.classes.length > 0) {
    const have = (node.attrs.class ?? '').split(/\s+/)
    for (const c of sel.classes) if (!have.includes(c)) return false
  }
  return true
}

/** Properties set on this element itself, after the cascade. */
export function ownStyle(node: SvgNode, rules: CssRule[]): StyleMap {
  const out: StyleMap = {}
  for (const name of PRESENTATION) {
    const v = node.attrs[name]
    if (v !== undefined) out[name] = v.trim()
  }
  const matching = rules.filter((r) => matches(node, r.selector))
  matching.sort((a, b) => a.specificity - b.specificity || a.order - b.order)
  for (const r of matching) Object.assign(out, r.decls)
  if (node.attrs.style) Object.assign(out, parseDeclarations(node.attrs.style))
  return out
}

/** Style of an element given its parent's computed style. */
export function computeStyle(node: SvgNode, rules: CssRule[], parent: StyleMap): StyleMap {
  const own = ownStyle(node, rules)
  const out: StyleMap = {}
  for (const name of INHERITED) {
    if (parent[name] !== undefined) out[name] = parent[name]
  }
  for (const [name, value] of Object.entries(own)) {
    if (value === 'inherit') {
      if (parent[name] !== undefined) out[name] = parent[name]
    } else {
      out[name] = value
    }
  }
  return out
}

/** A paint value as a plain colour, or null for "none". */
export function resolvePaint(
  value: string | undefined,
  fallback: string | null,
  color: string | undefined
): { paint: string | null; unsupported: boolean } {
  if (value === undefined) return { paint: fallback, unsupported: false }
  const v = value.trim()
  if (v === 'none' || v === 'transparent') return { paint: null, unsupported: false }
  if (v === 'currentColor' || v === 'currentcolor') return { paint: color ?? '#000000', unsupported: false }
  if (v.startsWith('url(')) {
    // Gradients and patterns: use the fallback colour written after the url(), or black.
    const rest = v.replace(/^url\([^)]*\)\s*/, '')
    if (rest === 'none') return { paint: null, unsupported: true }
    return { paint: rest || '#000000', unsupported: true }
  }
  return { paint: v, unsupported: false }
}
