/**
 * A tiny built-in stroke font for numbers on generated test pieces (ruler
 * labels, slot numbers), with the letters X and Y for marking directions. It
 * needs no font file, so test pieces work before any font support exists. Each glyph is a few polylines on a 4 x 6 grid, drawn as
 * single lines that a laser engraves as hairlines.
 */

import { type Pt, type Subpath, lineSeg } from '../bezier/cubic'

type Glyph = [number, number][][]

const GLYPHS: Record<string, Glyph> = {
  '0': [
    [
      [0, 0],
      [4, 0],
      [4, 6],
      [0, 6],
      [0, 0]
    ]
  ],
  '1': [
    [
      [1, 1],
      [2, 0],
      [2, 6]
    ],
    [
      [1, 6],
      [3, 6]
    ]
  ],
  '2': [
    [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
      [0, 6],
      [4, 6]
    ]
  ],
  '3': [
    [
      [0, 0],
      [4, 0],
      [4, 6],
      [0, 6]
    ],
    [
      [1, 3],
      [4, 3]
    ]
  ],
  '4': [
    [
      [0, 0],
      [0, 3],
      [4, 3]
    ],
    [
      [4, 0],
      [4, 6]
    ]
  ],
  '5': [
    [
      [4, 0],
      [0, 0],
      [0, 3],
      [4, 3],
      [4, 6],
      [0, 6]
    ]
  ],
  '6': [
    [
      [4, 0],
      [0, 0],
      [0, 6],
      [4, 6],
      [4, 3],
      [0, 3]
    ]
  ],
  '7': [
    [
      [0, 0],
      [4, 0],
      [1.5, 6]
    ]
  ],
  '8': [
    [
      [0, 0],
      [4, 0],
      [4, 6],
      [0, 6],
      [0, 0]
    ],
    [
      [0, 3],
      [4, 3]
    ]
  ],
  '9': [
    [
      [4, 3],
      [0, 3],
      [0, 0],
      [4, 0],
      [4, 6],
      [0, 6]
    ]
  ],
  '-': [
    [
      [0.5, 3],
      [3.5, 3]
    ]
  ],
  '+': [
    [
      [0.5, 3],
      [3.5, 3]
    ],
    [
      [2, 1.5],
      [2, 4.5]
    ]
  ],
  '.': [
    [
      [1.75, 5.5],
      [2.25, 5.5],
      [2.25, 6],
      [1.75, 6],
      [1.75, 5.5]
    ]
  ],
  // Two letters, for marking the directions on test pieces.
  X: [
    [
      [0, 0],
      [4, 6]
    ],
    [
      [4, 0],
      [0, 6]
    ]
  ],
  Y: [
    [
      [0, 0],
      [2, 3],
      [4, 0]
    ],
    [
      [2, 3],
      [2, 6]
    ]
  ],
  ' ': []
}

/** Advance per character, in grid units (glyph width 4 plus spacing). */
const ADVANCE = 5.5
const GRID_HEIGHT = 6

/** True when every character of the text has a glyph. */
export function canDraw(text: string): boolean {
  return [...text].every((c) => c in GLYPHS)
}

/** Width of the text at the given cap height. */
export function textWidth(text: string, height: number): number {
  const n = text.length
  if (n === 0) return 0
  return ((n - 1) * ADVANCE + 4) * (height / GRID_HEIGHT)
}

/**
 * The text as open polylines. (x, y) is the top-left corner of the first
 * character; `align` moves that anchor to the centre or the right end.
 * Characters without a glyph throw, so a label never silently goes missing.
 */
export function digitText(text: string, x: number, y: number, height: number, align: 'left' | 'center' | 'right' = 'left'): Subpath[] {
  const k = height / GRID_HEIGHT
  const w = textWidth(text, height)
  const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
  const out: Subpath[] = []
  ;[...text].forEach((c, i) => {
    const glyph = GLYPHS[c]
    if (!glyph) throw new Error(`No glyph for "${c}"`)
    const ox = x0 + i * ADVANCE * k
    for (const line of glyph) {
      const pts: Pt[] = line.map(([gx, gy]) => ({ x: ox + gx * k, y: y + gy * k }))
      const segs = pts.slice(1).map((p, j) => lineSeg(pts[j], p))
      out.push({ start: pts[0], segs, closed: false })
    }
  })
  return out
}
