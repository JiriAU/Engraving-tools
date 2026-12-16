import type { Pt } from '../bezier/cubic'

/** Affine matrix [a, b, c, d, e, f]:  x' = a x + c y + e,  y' = b x + d y + f */
export type Matrix = [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** m1 * m2: apply m2 first, then m1. */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ]
}

export function applyMatrix(m: Matrix, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }
}

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-300) throw new Error('Matrix cannot be inverted')
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det
  ]
}

/** Uniform scale equivalent of a matrix, for stroke widths. */
export function meanScale(m: Matrix): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
}

export function translate(tx: number, ty: number): Matrix {
  return [1, 0, 0, 1, tx, ty]
}

export function scale(sx: number, sy: number = sx): Matrix {
  return [sx, 0, 0, sy, 0, 0]
}

function numbers(s: string): number[] {
  return s
    .trim()
    .split(/[\s,]+/)
    .filter((t) => t.length > 0)
    .map(Number)
}

/** Parse an SVG transform attribute. */
export function parseTransform(value: string | undefined): Matrix {
  if (!value) return IDENTITY
  let m: Matrix = IDENTITY
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(value))) {
    const n = numbers(match[2])
    let t: Matrix = IDENTITY
    switch (match[1]) {
      case 'matrix':
        if (n.length === 6) t = [n[0], n[1], n[2], n[3], n[4], n[5]]
        break
      case 'translate':
        t = translate(n[0] ?? 0, n[1] ?? 0)
        break
      case 'scale':
        t = scale(n[0] ?? 1, n[1] ?? n[0] ?? 1)
        break
      case 'rotate': {
        const a = ((n[0] ?? 0) * Math.PI) / 180
        const r: Matrix = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]
        t = n.length >= 3 ? multiply(multiply(translate(n[1], n[2]), r), translate(-n[1], -n[2])) : r
        break
      }
      case 'skewX':
        t = [1, 0, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 1, 0, 0]
        break
      case 'skewY':
        t = [1, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]
        break
    }
    m = multiply(m, t)
  }
  return m
}
