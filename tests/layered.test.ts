import { describe, expect, it } from 'vitest'
import type { Pt, Subpath } from '../src/renderer/src/core/bezier/cubic'
import { HOLE_RIM, type LayeredOptions, MAX_LAYERS, PAGE_MARGIN, frontView, layerFiles, layered, spacerCount, spreadPoints } from '../src/renderer/src/core/layered/layered'
import { type InlayColour, visibleColours } from '../src/renderer/src/core/shape/inlay'
import { type Region, circle, holesOf, overlap, regionArea, regionBounds, regionOf, ringContains, subtract, unite, withoutHoles } from '../src/renderer/src/core/shape/region'
import { CUT_COLOR, GUIDE_COLOR, SCORE_COLOR } from '../src/renderer/src/core/svg/laser'
import { ellipsePath, rectPath } from '../src/renderer/src/core/svg/shapes'
import type { FlatGroup, FlatNode } from '../src/renderer/src/core/svg/types'

const box = (x: number, y: number, w: number, h: number): Region => regionOf(rectPath(x, y, w, h))
const disc = (x: number, y: number, r: number): Region => unite([circle(x, y, r)])
const colour = (color: string, region: Region): InlayColour => ({ color, region })
const inside = (region: Region, p: Pt): boolean => region.reduce((n, ring) => n + (ringContains(ring, p) ? 1 : 0), 0) % 2 === 1
const points = (subpaths: Subpath[]): Pt[] => subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((s) => s.p)])

/** A small scene drawn back to front: a backdrop, a hill that reaches the bottom edge, and a sun on the hill. */
const SCENE: InlayColour[] = (() => {
  const read = visibleColours({
    type: 'group',
    children: [
      { type: 'path', subpaths: rectPath(0, 0, 100, 60), style: { fill: '#bcd6e8', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} } },
      { type: 'path', subpaths: rectPath(0, 30, 100, 30), style: { fill: '#4f7a5a', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} } },
      { type: 'path', subpaths: rectPath(40, 20, 20, 20), style: { fill: '#f4c95d', stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} } }
    ]
  })
  return read.colours
})()

const FRAME: LayeredOptions = { layerOf: [0, 1, 2], under: 'solid', align: { kind: 'frame', shape: 'rectangle', width: 8, solidBack: true, spacers: 0 }, numbers: 'hidden', minWidth: 0 }
const BY_EYE: LayeredOptions = { ...FRAME, align: { kind: 'none' } }

function find(node: FlatNode, id: string): FlatNode[] {
  if (node.type !== 'group') return []
  return [...(node.id === id ? [node] : []), ...node.children.flatMap((c) => find(c, id))]
}
function strokes(group: FlatGroup): string[] {
  const out: string[] = []
  const visit = (n: FlatNode): void => {
    if (n.type === 'group') n.children.forEach(visit)
    else if (n.type === 'path' && n.style.stroke) out.push(n.style.stroke)
  }
  visit(group)
  return [...new Set(out)]
}

describe('layers of a design', () => {
  it('stacks the colours in drawing order, each sheet solid under the ones in front of it', () => {
    const made = layered(SCENE, BY_EYE)
    expect(made.layers.map((l) => l.number)).toEqual([1, 2, 3])
    expect(made.layers.map((l) => l.color)).toEqual(['#bcd6e8', '#4f7a5a', '#f4c95d'])
    const [back, hill, sun] = made.layers.map((l) => regionArea(l.region))
    expect(back).toBeCloseTo(6000, 0)
    // the hill sheet has the sun's area too: what shows of the sun above the hill, 20 x 10
    expect(hill).toBeCloseTo(3000 + 200, 0)
    expect(sun).toBeCloseTo(400, 0)
    // every sheet holds the one in front of it
    for (let k = 1; k < made.layers.length; k++) {
      expect(regionArea(subtract(made.layers[k].region, made.layers[k - 1].region))).toBeLessThan(0.5)
    }
    expect(made.layers.every((l) => l.pieces === 1)).toBe(true)
    expect(made.outline).toBeNull()
    expect(made.page).toEqual({ x: -PAGE_MARGIN, y: -PAGE_MARGIN, width: 100 + 2 * PAGE_MARGIN, height: 60 + 2 * PAGE_MARGIN })
  })

  it('leaves no hairline slits where colours meet along curves', () => {
    const fill = (fill: string) => ({ fill, stroke: null, strokeWidth: 0, fillRule: 'nonzero' as const, opacity: 1, extra: {} })
    const read = visibleColours({
      type: 'group',
      children: [
        { type: 'path', subpaths: rectPath(0, 0, 100, 60), style: fill('#bcd6e8') },
        { type: 'path', subpaths: ellipsePath(50, 60, 50, 28), style: fill('#4f7a5a') },
        { type: 'path', subpaths: ellipsePath(50, 34, 12, 12), style: fill('#f4c95d') },
        { type: 'path', subpaths: ellipsePath(30, 45, 6, 9), style: fill('#24402c') }
      ]
    })
    const made = layered(read.colours, { ...BY_EYE, layerOf: [0, 1, 2, 3] })
    expect(made.layers.map((l) => holesOf(l.region).length)).toEqual([0, 0, 0, 0])
    // the sun and the tree stand apart on the third sheet
    expect(made.layers.map((l) => l.pieces)).toEqual([1, 1, 2, 1])
  })

  it('leaves a sheet open under the parts in front of it when asked', () => {
    const made = layered(SCENE, { ...BY_EYE, under: 'open' })
    const [back, hill, sun] = made.layers.map((l) => regionArea(l.region))
    // what shows of each colour from the front, and no slivers where colours meet
    expect(back).toBeCloseTo(6000 - 3000 - 200, 0)
    expect(hill).toBeCloseTo(3000 - 200, 0)
    expect(sun).toBeCloseTo(400, 0)
    expect(regionArea(overlap(made.layers[0].region, made.layers[1].region))).toBeLessThan(0.5)
  })

  it('puts colours together in one layer, leaves some out, and skips layers nothing is in', () => {
    const made = layered(SCENE, { ...BY_EYE, layerOf: [0, null, 4] })
    expect(made.layers.length).toBe(2)
    expect(made.layers.map((l) => l.colours)).toEqual([[0], [2]])
    const merged = layered(SCENE, { ...BY_EYE, layerOf: [0, 1, 1] })
    expect(merged.layers.length).toBe(2)
    expect(merged.layers[1].colours).toEqual([1, 2])
    expect(regionArea(merged.layers[1].region)).toBeCloseTo(3200, 0)
  })

  it('refuses when nothing is in a layer, or when there are too many layers', () => {
    expect(() => layered(SCENE, { ...BY_EYE, layerOf: [null, null, null] })).toThrow(/at least one colour/)
    const many = Array.from({ length: MAX_LAYERS + 1 }, (_, i) => colour(`#0000${String(i).padStart(2, '0')}`, box(i * 10, 0, 5, 5)))
    expect(() => layered(many, { ...BY_EYE, layerOf: many.map((_, i) => i) })).toThrow(/Up to 12/)
    expect(() => layered(SCENE, { ...FRAME, align: { kind: 'frame', shape: 'rectangle', width: 0, solidBack: true, spacers: 0 } })).toThrow(/width/)
  })
})

describe('frames', () => {
  it('puts a frame round every sheet and joins to it what touches the edge of the design', () => {
    const made = layered(SCENE, { ...FRAME, under: 'open', align: { kind: 'frame', shape: 'rectangle', width: 8, solidBack: false, spacers: 0 } })
    expect(regionBounds(made.outline!)).toEqual({ x: -8, y: -8, width: 116, height: 76 })
    expect(made.sheet).toEqual({ x: -8, y: -8, width: 116, height: 76 })
    // the hill reaches the bottom edge and holds on; the sun floats in the open sheet
    expect(made.layers[1].pieces).toBe(1)
    expect(made.layers[2].pieces).toBe(2)
    // the frame reaches a twentieth of a millimetre into the design
    const frameArea = 116 * 76 - 100 * 60 + 0.05 * 2 * (100 + 60)
    expect(regionArea(made.layers[2].region)).toBeCloseTo(frameArea + 400, 0)
  })

  it('makes the back sheet solid', () => {
    const made = layered([colour('#111111', disc(50, 50, 20)), colour('#222222', disc(50, 50, 10))], { ...FRAME, align: { kind: 'frame', shape: 'rectangle', width: 5, solidBack: true, spacers: 0 } })
    expect(regionArea(made.layers[0].region)).toBeCloseTo(made.sheet.width * made.sheet.height, 3)
    expect(made.sheet.width).toBeCloseTo(50, 1)
    expect(withoutHoles(made.layers[0].region).length).toBe(1)
  })

  it('draws a round frame just wide enough for the design, and spacers of the frame alone', () => {
    const made = layered([colour('#111111', disc(50, 50, 20)), colour('#222222', disc(50, 50, 10))], {
      ...FRAME,
      align: { kind: 'frame', shape: 'circle', width: 6, solidBack: false, spacers: 2 }
    })
    const b = regionBounds(made.outline!)!
    expect(b.width).toBeCloseTo(52, 1)
    expect(b.x + b.width / 2).toBeCloseTo(50, 1)
    expect(regionArea(made.spacer!)).toBeCloseTo(Math.PI * (26 * 26 - 19.95 * 19.95), 0)
    expect(made.spacersBetween).toBe(2)
    expect(spacerCount(made)).toBe(2)
    // the back disc touches the frame all round: one piece
    expect(made.layers[0].pieces).toBe(1)
    expect(made.layers[1].pieces).toBe(2)
  })

  it('has no spacers without a frame or with a single layer', () => {
    expect(layered(SCENE, BY_EYE).spacer).toBeNull()
    const one = layered(SCENE, { ...FRAME, layerOf: [0, null, null], align: { kind: 'frame', shape: 'rectangle', width: 5, solidBack: true, spacers: 1 } })
    expect(one.spacer).toBeNull()
    expect(spacerCount(one)).toBe(0)
  })
})

describe('alignment holes', () => {
  // as seen from the front: each ring shows round the one in front of it
  const flower: InlayColour[] = [
    colour('#c0583e', subtract(disc(30, 30, 28), disc(30, 30, 18))),
    colour('#e39a5a', subtract(disc(30, 30, 18), disc(30, 30, 8))),
    colour('#f3d27a', disc(30, 30, 8))
  ]
  const HOLES: LayeredOptions = { ...BY_EYE, layerOf: [0, 1, 2], align: { kind: 'holes', count: 2, diameter: 3 } }

  it('goes through every sheet where all of them have material, with a rim round each hole', () => {
    const made = layered(flower, HOLES)
    expect(made.holes.length).toBe(2)
    expect(made.holeNote).toBeNull()
    const [a, b] = made.holes
    // as far apart as the smallest sheet allows
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(2 * (8 - 1.5 - HOLE_RIM), 0)
    for (const layer of made.layers) {
      for (const h of made.holes) {
        expect(inside(layer.region, h)).toBe(false)
        expect(inside(layer.region, { x: h.x + 1.5 + HOLE_RIM / 2, y: h.y })).toBe(true)
      }
      expect(regionArea(overlap(layer.region, disc(a.x, a.y, 1.5)))).toBeLessThan(0.05)
    }
  })

  it('puts a single hole in the middle', () => {
    const made = layered(flower, { ...HOLES, align: { kind: 'holes', count: 1, diameter: 4 } })
    expect(made.holes.length).toBe(1)
    expect(made.holes[0].x).toBeCloseTo(30, 6)
    expect(made.holes[0].y).toBeCloseTo(30, 6)
  })

  it('says so when there is no room', () => {
    const tight = layered(flower, { ...HOLES, align: { kind: 'holes', count: 3, diameter: 6 } })
    expect(tight.holes.length).toBeLessThan(3)
    expect(tight.holeNote).toMatch(/room for only/)
    const none = layered(flower, { ...HOLES, under: 'open' })
    expect(none.holes).toEqual([])
    expect(none.holeNote).toMatch(/No place is in every layer/)
  })

  it('spreads points far apart', () => {
    const room = box(0, 0, 40, 10)
    const two = spreadPoints(room, 2, 5, { x: 20, y: 5 })
    expect(Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y)).toBeCloseTo(Math.hypot(40, 10), 6)
    const three = spreadPoints(room, 3, 5, { x: 20, y: 5 })
    expect(three.length).toBe(3)
    expect(spreadPoints([], 2, 5, { x: 0, y: 0 })).toEqual([])
  })
})

describe('numbers and files', () => {
  it('hides each number under the next sheet, and the front one is a guide', () => {
    const made = layered(SCENE, FRAME)
    const files = layerFiles(made)
    expect(files.layers.length).toBe(3)
    for (let k = 0; k < 2; k++) {
      const label = made.layers[k].label!
      expect(label.hidden).toBe(true)
      const score = find(files.layers[k], 'score')
      expect(score.length).toBe(1)
      const digits = points((score[0] as FlatGroup).children.flatMap((c) => (c.type === 'path' ? c.subpaths : [])))
      expect(digits.every((p) => inside(made.layers[k + 1].region, p) && inside(made.layers[k].region, p))).toBe(true)
    }
    expect(made.layers[2].label!.hidden).toBe(false)
    expect(find(files.layers[2], 'guide').length).toBe(1)
    expect(files.layers.every((f) => strokes(f).includes(CUT_COLOR))).toBe(true)
    expect(strokes(files.layers[0])).toContain(SCORE_COLOR)
    expect(strokes(files.layers[2])).toContain(GUIDE_COLOR)
    expect(files.spacer).toBeNull()
  })

  it('hides numbers under a spacer, on the frame', () => {
    const made = layered(SCENE, { ...FRAME, align: { kind: 'frame', shape: 'rectangle', width: 8, solidBack: true, spacers: 1 } })
    const label = made.layers[1].label!
    expect(label.hidden).toBe(true)
    expect(inside(made.spacer!, label)).toBe(true)
    expect(layerFiles(made).spacer).not.toBeNull()
  })

  it('makes numbers guides, or leaves them out', () => {
    expect(layered(SCENE, { ...FRAME, numbers: 'guide' }).layers.every((l) => l.label && !l.label.hidden)).toBe(true)
    const none = layered(SCENE, { ...FRAME, numbers: 'none' })
    expect(none.layers.every((l) => l.label === null)).toBe(true)
    expect(layerFiles(none).layers.every((f) => find(f, 'score').length === 0 && find(f, 'guide').length === 0)).toBe(true)
  })

  it('reports parts narrower than the limit', () => {
    const thin = [colour('#111111', box(0, 0, 40, 40)), colour('#222222', unite(box(5, 5, 30, 10), box(5, 15, 1, 20)))]
    const made = layered(thin, { ...BY_EYE, minWidth: 2 })
    expect(made.layers[1].thin.length).toBeGreaterThan(0)
    expect(made.layers[0].thin.length).toBe(0)
  })

  it('shows the stack from the front with a shadow under every sheet but the back one', () => {
    const view = frontView(layered(SCENE, FRAME), false)
    expect(view.children.length).toBe(3 + 2)
  })
})
