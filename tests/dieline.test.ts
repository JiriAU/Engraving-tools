import { describe, expect, it } from 'vitest'
import { DIELINE_DEFAULTS, type DielineOptions, arcLength, arcPoints, fitsSheet, makeDieline } from '../src/renderer/src/core/dieline/dieline'
import { regionArea, ringContains } from '../src/renderer/src/core/shape/region'

const tuck = (o: Partial<DielineOptions> = {}): DielineOptions => ({ ...DIELINE_DEFAULTS, ...o })

/** Whether a point is on the card: inside the outline and not in a hole. */
function onCard(cut: ReturnType<typeof makeDieline>['pieces'][number]['cut'], p: { x: number; y: number }): boolean {
  let inside = 0
  for (const ring of cut) if (ringContains(ring, p)) inside++
  return inside % 2 === 1
}

describe('arcs', () => {
  it('bulges by the sagitta, to the side its sign gives', () => {
    const up = arcPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 20)
    expect(Math.min(...up.map((p) => p.y))).toBeCloseTo(-20, 1)
    expect(Math.max(...up.map((p) => p.y))).toBeLessThan(1e-9)
    const down = arcPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, -20)
    expect(Math.max(...down.map((p) => p.y))).toBeCloseTo(20, 1)
    expect(up[0]).toEqual({ x: 0, y: 0 })
    expect(up[up.length - 1]).toEqual({ x: 100, y: 0 })
  })

  it('measures an arc longer than its chord', () => {
    expect(arcLength(100, 0)).toBe(100)
    // a half circle
    expect(arcLength(100, 50)).toBeCloseTo(50 * Math.PI, 6)
    const pts = arcPoints({ x: 0, y: 0 }, { x: 80, y: 0 }, 15, 0.1)
    let len = 0
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    expect(len).toBeCloseTo(arcLength(80, 15), 1)
  })
})

describe('tuck-end box', () => {
  it('lays out back, side, front, side and a glue tab, each wall larger by the card', () => {
    const o = tuck({ length: 60, width: 30, height: 90, thickness: 0.5, glueTab: 12 })
    const d = makeDieline(o)
    expect(d.pieces).toHaveLength(1)
    const p = d.pieces[0]
    const xs = p.scores.filter((s) => s.length === 2 && s[0].x === s[1].x).map((s) => s[0].x)
    expect(xs).toEqual([60.5, 91, 151.5, 182])
    // the body plus the glue tab across
    expect(p.bounds.x).toBeCloseTo(0, 6)
    expect(p.bounds.width).toBeCloseTo(182 + 12, 6)
    expect(d.outside).toEqual({ length: 61, width: 31, height: 91 })
  })

  it('puts the top lid on the back and, for a reverse tuck, the bottom lid on the front', () => {
    const d = makeDieline(tuck({ tuck: 'reverse', thumbNotch: false }))
    const p = d.pieces[0]
    const L = 60.4
    const W = 30.4
    const H = 90.8
    // above the back: the lid; above the front: nothing
    expect(onCard(p.cut, { x: L / 2, y: -W / 2 })).toBe(true)
    expect(onCard(p.cut, { x: L + W + L / 2, y: -W / 2 })).toBe(false)
    // below the front: the lid; below the back: nothing
    expect(onCard(p.cut, { x: L + W + L / 2, y: H + W / 2 })).toBe(true)
    expect(onCard(p.cut, { x: L / 2, y: H + W / 2 })).toBe(false)
    const straight = makeDieline(tuck({ tuck: 'straight', thumbNotch: false })).pieces[0]
    expect(onCard(straight.cut, { x: L / 2, y: H + W / 2 })).toBe(true)
    expect(onCard(straight.cut, { x: L + W + L / 2, y: H + W / 2 })).toBe(false)
  })

  it('cuts the dust flaps free of the lid, and a thumb notch into the front', () => {
    const p = makeDieline(tuck({ thumbNotch: true })).pieces[0]
    const L = 60.4
    const W = 30.4
    // just above the fold, on the line between the lid and the first dust flap
    expect(onCard(p.cut, { x: L + 0.1, y: -2 })).toBe(false)
    expect(onCard(p.cut, { x: L + W / 2, y: -2 })).toBe(true)
    // the notch, just under the front's top edge
    expect(onCard(p.cut, { x: L + W + L / 2, y: 1 })).toBe(false)
    expect(onCard(p.cut, { x: L + W + L / 2, y: 20 })).toBe(true)
  })

  it('keeps every score on the card', () => {
    for (const kind of ['tuck', 'pillow', 'gift'] as const) {
      for (const p of makeDieline(tuck({ kind })).pieces) {
        for (const s of p.scores) {
          for (let i = 1; i < s.length; i++) {
            const m = { x: (s[i].x + s[i - 1].x) / 2, y: (s[i].y + s[i - 1].y) / 2 }
            // a score lies between two parts of the card: a step off it to one side is on the card
            const dx = s[i].x - s[i - 1].x
            const dy = s[i].y - s[i - 1].y
            const l = Math.hypot(dx, dy) || 1
            const side = [
              { x: m.x - (dy / l) * 0.3, y: m.y + (dx / l) * 0.3 },
              { x: m.x + (dy / l) * 0.3, y: m.y - (dx / l) * 0.3 }
            ]
            expect(side.every((q) => onCard(p.cut, q)), `${kind} ${p.name} score at ${m.x.toFixed(1)}, ${m.y.toFixed(1)}`).toBe(true)
          }
        }
      }
    }
  })

  it('places the logo space in the middle of the front, inside it', () => {
    const p = makeDieline(tuck({ logo: { width: 40, height: 40 } })).pieces[0]
    const L = 60.4
    const W = 30.4
    expect(p.logo).not.toBeNull()
    expect(p.logo!.x + p.logo!.width / 2).toBeCloseTo(L + W + L / 2, 6)
    const small = makeDieline(tuck({ logo: { width: 400, height: 20 } })).pieces[0]
    expect(small.logo!.width).toBeLessThanOrEqual(L - 8 + 1e-9)
    expect(makeDieline(tuck({ logo: null })).pieces[0].logo).toBeNull()
  })

  it('warns about a tuck longer than the box is deep', () => {
    expect(makeDieline(tuck({ tuckLength: 50 })).warnings.join(' ')).toMatch(/tuck is longer/)
    expect(makeDieline(tuck()).warnings).toEqual([])
  })
})

describe('pillow box', () => {
  it('makes each wall as wide as its curve, with curved ends to cut and score', () => {
    const o = tuck({ kind: 'pillow', pillowWidth: 80, pillowDepth: 30, pillowLength: 140, thickness: 0.4 })
    const p = makeDieline(o).pieces[0]
    const P = arcLength(80, 15) + 0.4
    expect(P).toBeGreaterThan(80)
    // the outline bulges beyond the straight ends by the depth's half
    expect(p.bounds.y).toBeCloseTo(-15, 1)
    expect(p.bounds.y + p.bounds.height).toBeCloseTo(155, 1)
    // the middle of the first wall's top end: card above the straight line, none below the score
    expect(onCard(p.cut, { x: P / 2, y: -5 })).toBe(true)
    const arcs = p.scores.filter((s) => s.length > 2)
    expect(arcs).toHaveLength(4)
    expect(Math.max(...arcs[0].map((q) => q.y))).toBeCloseTo(15, 1)
  })

  it('refuses a box deeper than it is wide', () => {
    expect(() => makeDieline(tuck({ kind: 'pillow', pillowWidth: 40, pillowDepth: 50 }))).toThrow(/wider than it is deep/)
  })
})

describe('gift box', () => {
  it('makes a tray and a lid that fits over it with the play', () => {
    const d = makeDieline(tuck({ kind: 'gift', length: 100, width: 80, height: 50, lidHeight: 20, thickness: 0.5, play: 1 }))
    expect(d.pieces.map((p) => p.name)).toEqual(['gift box base', 'gift box lid'])
    const [base, lid] = d.pieces
    // floors: the base 100.5 across; the lid's inside is the base's outside (101) and the play
    const floor = (p: typeof base): number => p.scores[0][1].x - p.scores[0][0].x
    expect(floor(base)).toBeCloseTo(100.5, 6)
    expect(floor(lid)).toBeCloseTo(102.5, 6)
    expect(lid.logo).not.toBeNull()
    expect(base.logo).toBeNull()
    expect(regionArea(lid.cut)).toBeGreaterThan(regionArea(base.cut) * 0.5)
  })

  it('leaves the corner tabs clear of the short walls', () => {
    const base = makeDieline(tuck({ kind: 'gift', length: 100, width: 80, height: 50, thickness: 0.5 })).pieces[0]
    // between the tab on the back wall and the left wall, at the corner
    expect(onCard(base.cut, { x: -10, y: -0.25 })).toBe(false)
    expect(onCard(base.cut, { x: -10, y: -5 })).toBe(true)
    expect(onCard(base.cut, { x: -10, y: 5 })).toBe(true)
  })
})

describe('sheets', () => {
  it('fits a piece either way round', () => {
    const p = makeDieline(tuck()).pieces[0]
    expect(fitsSheet(p, { width: 498, height: 319 }, 5)).toBe(true)
    expect(fitsSheet(p, { width: p.bounds.height + 10, height: p.bounds.width + 10 }, 5)).toBe(true)
    expect(fitsSheet(p, { width: 100, height: 100 }, 5)).toBe(false)
  })
})
