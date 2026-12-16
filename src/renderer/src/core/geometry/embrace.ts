/**
 * The trapezoid method from Embrace Making's "Graphic Correction For Tapered
 * Tumblers" calculator, reproduced for comparison.
 *
 *   d1    large diameter          d2    small diameter
 *   z     vertical height between them
 *   y1    distance from the large diameter to the nearest edge of the graphic
 *   xNom  wanted graphic width    yNom  wanted graphic height
 *
 * x1 is the width of the edge nearest the large end, x2 the width of the far
 * edge. The reference diameter is d1.
 */
export interface EmbraceResult {
  x1: number
  /** x2 as their calculator computes it */
  x2: number
  /** x2 for the same straight-sided model, computed without their shortcut */
  x2Exact: number
}

export function embraceTrapezoid(
  d1: number,
  d2: number,
  z: number,
  y1: number,
  xNom: number,
  yNom: number
): EmbraceResult {
  const tanBeta = (d1 - d2) / (2 * z)
  const dAt = (y: number): number => 2 * (d1 / 2 - tanBeta * y)
  const x1 = (d1 * xNom) / dAt(y1)
  return {
    x1,
    x2: (d1 * x1) / dAt(yNom),
    x2Exact: (d1 * xNom) / dAt(y1 + yNom)
  }
}
