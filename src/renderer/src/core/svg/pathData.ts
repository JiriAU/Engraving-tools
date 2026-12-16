import svgpath from 'svgpath'
import { type Pt, type Subpath, lerp, lineSeg, quadSeg } from '../bezier/cubic'

/** Parse a path "d" attribute into subpaths made only of cubic segments. */
export function parsePathData(d: string): Subpath[] {
  const out: Subpath[] = []
  let current: Subpath | null = null
  let cur: Pt = { x: 0, y: 0 }
  let start: Pt = { x: 0, y: 0 }

  const ensure = (): Subpath => {
    if (!current) {
      current = { start: { ...start }, segs: [], closed: false }
      out.push(current)
    }
    return current
  }

  svgpath(d)
    .abs()
    .unarc()
    .unshort()
    .iterate((seg) => {
      const s = seg as unknown as [string, ...number[]]
      switch (s[0]) {
        case 'M':
          cur = { x: s[1], y: s[2] }
          start = cur
          current = { start: { ...cur }, segs: [], closed: false }
          out.push(current)
          break
        case 'L':
        case 'H':
        case 'V': {
          const p = s[0] === 'L' ? { x: s[1], y: s[2] } : s[0] === 'H' ? { x: s[1], y: cur.y } : { x: cur.x, y: s[1] }
          ensure().segs.push(lineSeg(cur, p))
          cur = p
          break
        }
        case 'C': {
          const p = { x: s[5], y: s[6] }
          ensure().segs.push({ c1: { x: s[1], y: s[2] }, c2: { x: s[3], y: s[4] }, p })
          cur = p
          break
        }
        case 'Q': {
          const p = { x: s[3], y: s[4] }
          ensure().segs.push(quadSeg(cur, { x: s[1], y: s[2] }, p))
          cur = p
          break
        }
        case 'Z':
        case 'z':
          if (current) current.closed = true
          cur = start
          current = null
          break
      }
    })

  return out.filter((sp) => sp.segs.length > 0)
}

export function formatNumber(n: number, decimals: number): string {
  const s = n.toFixed(decimals)
  if (s.indexOf('.') < 0) return s
  const t = s.replace(/0+$/, '').replace(/\.$/, '')
  return t === '-0' ? '0' : t
}

function isLine(a: Pt, c1: Pt, c2: Pt, b: Pt, eps: number): boolean {
  const e1 = lerp(a, b, 1 / 3)
  const e2 = lerp(a, b, 2 / 3)
  return (
    Math.abs(c1.x - e1.x) < eps &&
    Math.abs(c1.y - e1.y) < eps &&
    Math.abs(c2.x - e2.x) < eps &&
    Math.abs(c2.y - e2.y) < eps
  )
}

/** Write subpaths as a path "d" attribute. Straight segments are written as lines. */
export function toPathData(subpaths: Subpath[], decimals = 3): string {
  const f = (n: number): string => formatNumber(n, decimals)
  const eps = 0.5 * Math.pow(10, -decimals)
  const parts: string[] = []
  for (const sp of subpaths) {
    if (sp.segs.length === 0) continue
    parts.push(`M${f(sp.start.x)} ${f(sp.start.y)}`)
    let cur = sp.start
    for (const s of sp.segs) {
      if (isLine(cur, s.c1, s.c2, s.p, eps)) {
        parts.push(`L${f(s.p.x)} ${f(s.p.y)}`)
      } else {
        parts.push(`C${f(s.c1.x)} ${f(s.c1.y)} ${f(s.c2.x)} ${f(s.c2.y)} ${f(s.p.x)} ${f(s.p.y)}`)
      }
      cur = s.p
    }
    if (sp.closed) parts.push('Z')
  }
  return parts.join('')
}
