import type { SvgNode } from './types'

/**
 * Parse SVG text into a plain tree. This is the only place the artwork touches
 * the browser's parser; the document is never attached to the page, so nothing
 * in it can run or load.
 */
export function parseSvg(text: string): SvgNode {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.nodeName.toLowerCase() === 'parsererror' || doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('This file is not a valid SVG.')
  }
  if (localName(root) !== 'svg') {
    throw new Error('This file is not an SVG (no <svg> element at the top).')
  }
  return convert(root)
}

function localName(el: Element): string {
  return (el.localName || el.nodeName.replace(/^.*:/, '')).toLowerCase()
}

function convert(el: Element): SvgNode {
  const attrs: Record<string, string> = {}
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    attrs[a.name] = a.value
  }
  // Older files write xlink:href; newer ones href.
  if (attrs.href === undefined && attrs['xlink:href'] !== undefined) attrs.href = attrs['xlink:href']

  const children: SvgNode[] = []
  let text = ''
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i]
    if (c.nodeType === 1) children.push(convert(c as Element))
    else if (c.nodeType === 3 || c.nodeType === 4) text += c.nodeValue ?? ''
  }
  return { tag: localName(el), attrs, children, text }
}
