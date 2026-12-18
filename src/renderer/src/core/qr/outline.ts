/**
 * QR squares as vector artwork. Touching squares are merged into single
 * outlines, so a code is a few dozen shapes and not thousands of squares.
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'
import type { FlatDoc, PathStyle } from '../svg/types'
import type { QrMatrix } from './encode'

/** Empty border the QR standard asks for, in squares. Scanners need it. */
export const QUIET_ZONE = 4

// Directions in drawing order (y down): right, down, left, up.
const DX = [1, 0, -1, 0]
const DY = [0, 1, 0, -1]

/**
 * Outlines of the filled cells of a grid, one closed polygon per boundary,
 * in cell units with (0, 0) at the top-left corner of cell [0][0].
 *
 * Outer boundaries run clockwise and holes anticlockwise, so the result fills
 * correctly under both the nonzero and the even-odd rule. Cells that touch
 * only at a corner stay separate shapes. Straight runs are single edges.
 */
export function mergeCells(filled: boolean[][]): Subpath[] {
  const rows = filled.length
  const cols = rows > 0 ? filled[0].length : 0
  const at = (r: number, c: number): boolean => r >= 0 && r < rows && c >= 0 && c < cols && filled[r][c]
  const stride = cols + 1
  // A boundary edge is one cell side with a filled cell on its right. Key: vertex * 4 + direction.
  const edges = new Set<number>()
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!filled[r][c]) continue
      if (!at(r - 1, c)) edges.add((r * stride + c) * 4 + 0)
      if (!at(r, c + 1)) edges.add((r * stride + c + 1) * 4 + 1)
      if (!at(r + 1, c)) edges.add(((r + 1) * stride + c + 1) * 4 + 2)
      if (!at(r, c - 1)) edges.add(((r + 1) * stride + c) * 4 + 3)
    }
  }

  const out: Subpath[] = []
  const todo = new Set(edges)
  for (const first of edges) {
    if (!todo.has(first)) continue
    const corners: Pt[] = []
    let edge = first
    do {
      todo.delete(edge)
      const dir = edge % 4
      const v = (edge - dir) / 4
      const x = (v % stride) + DX[dir]
      const y = Math.floor(v / stride) + DY[dir]
      const end = y * stride + x
      // Prefer the right turn: where two cells touch at a corner this stays with the same cell.
      let next = -1
      for (const turn of [1, 0, 3]) {
        const candidate = end * 4 + ((dir + turn) % 4)
        if (edges.has(candidate)) {
          next = candidate
          break
        }
      }
      if (next < 0) throw new Error('Open outline in cell grid')
      if (next % 4 !== dir) corners.push({ x, y })
      edge = next
    } while (edge !== first)
    const segs = corners.map((p, i) => lineSeg(corners[(i + corners.length - 1) % corners.length], p))
    // Start at the last corner; the closing edge back to it is implied by `closed`.
    const start = corners[corners.length - 1]
    out.push({ start, segs: segs.slice(0, -1), closed: true })
  }
  return out
}

/** What the laser removes: the squares themselves, or everything around them. */
export type QrEngrave = 'squares' | 'background'

/** The whole code including its empty border, as a grid of cells to engrave. */
export function engravedCells(qr: QrMatrix, engrave: QrEngrave, quiet = QUIET_ZONE): boolean[][] {
  const total = qr.size + 2 * quiet
  const cells: boolean[][] = []
  for (let r = 0; r < total; r++) {
    const row: boolean[] = []
    for (let c = 0; c < total; c++) {
      const inside = r >= quiet && r < quiet + qr.size && c >= quiet && c < quiet + qr.size
      const dark = inside && qr.dark[r - quiet][c - quiet]
      row.push(engrave === 'squares' ? dark : !dark)
    }
    cells.push(row)
  }
  return cells
}

const FILL: PathStyle = { fill: '#000000', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }

/**
 * The code as a document one unit per square, border included, ready to be
 * placed like any other artwork. The artboard is the full square with its
 * border, so placing by artboard keeps the border on the item.
 */
export function qrDocument(qr: QrMatrix, engrave: QrEngrave, quiet = QUIET_ZONE): FlatDoc {
  const total = qr.size + 2 * quiet
  return {
    artboard: { x: 0, y: 0, width: total, height: total },
    physicalMm: null,
    root: {
      type: 'group',
      id: 'qr-code',
      children: [{ type: 'path', id: 'qr-squares', subpaths: mergeCells(engravedCells(qr, engrave, quiet)), style: FILL }]
    },
    diagnostics: []
  }
}

/** Side of one square in millimetres when the code, border included, is `sideMm` wide. */
export function squareSize(qr: QrMatrix, sideMm: number, quiet = QUIET_ZONE): number {
  return sideMm / (qr.size + 2 * quiet)
}

/** How far round an item of the given diameter a code `sideMm` wide reaches, in degrees. */
export function wrapDegrees(sideMm: number, diameter: number): number {
  return (sideMm / (Math.PI * diameter)) * 360
}

/**
 * Above this a phone sees the edges of the code too much from the side. A
 * quarter turn is a starting figure from the geometry (the outer squares look
 * 30% narrower); it has not been tested on a real cup yet.
 */
export const MAX_WRAP_DEGREES = 90
