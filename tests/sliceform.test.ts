import { describe, expect, it } from 'vitest'
import { builtInSolid, chain, parseStl, sliceMesh, sliceSolid } from '../src/renderer/src/core/sliceform/mesh'
import { assembleSlices, lineStretches, makeSliceForm, segmentText, sliceSheets } from '../src/renderer/src/core/sliceform/sliceform'
import { evenOddRegion, overlap, regionArea } from '../src/renderer/src/core/shape/region'

/** A cube from 0 to 10 as a binary STL. */
function cubeStl(): Uint8Array {
  const v = [
    [0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0],
    [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]
  ]
  const faces = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]
  ]
  const bytes = new Uint8Array(84 + faces.length * 50)
  const view = new DataView(bytes.buffer)
  view.setUint32(80, faces.length, true)
  faces.forEach((f, i) => f.forEach((k, c) => v[k].forEach((n, a) => view.setFloat32(84 + i * 50 + 12 + c * 12 + a * 4, n, true))))
  return bytes
}

describe('slicing', () => {
  it('reads binary and text STL files', () => {
    expect(parseStl(cubeStl()).positions.length).toBe(12 * 9)
    const text = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n'
    expect(Array.from(parseStl(new TextEncoder().encode(text)).positions)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0])
    expect(() => parseStl(new TextEncoder().encode('hello'))).toThrow(/not an STL/)
  })

  it('cuts a mesh into closed outlines', () => {
    const mesh = parseStl(cubeStl())
    const { rings, open } = sliceMesh(mesh, 'x', 5)
    expect(open).toBe(0)
    expect(rings).toHaveLength(1)
    expect(regionArea(evenOddRegion(rings))).toBeCloseTo(100)
  })

  it('cuts a solid into outlines on a grid', () => {
    const sphere = builtInSolid('sphere', 100)
    const rings = sliceSolid(sphere, 'x', 0)
    expect(rings).toHaveLength(1)
    expect(regionArea(evenOddRegion(rings))).toBeCloseTo(Math.PI * 50 * 50, -2)
    // a torus seen through its middle is two rounds
    expect(sliceSolid(builtInSolid('torus', 100), 'x', 0)).toHaveLength(2)
  })

  it('joins segments whichever way they run', () => {
    const p = (x: number, y: number): { x: number; y: number } => ({ x, y })
    const { rings, open } = chain([
      [p(0, 0), p(1, 0)],
      [p(1, 1), p(1, 0)],
      [p(1, 1), p(0, 1)],
      [p(0, 0), p(0, 1)]
    ])
    expect(open).toBe(0)
    expect(rings[0]).toHaveLength(4)
  })

  it('finds the stretches of a line inside a region', () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 }
    ]
    expect(lineStretches([ring], 5)).toEqual([[0, 10]])
  })
})

describe('slice form', () => {
  const BASE = { shape: { builtIn: 'sphere' as const }, size: 120, across: 5, along: 5, material: { thickness: 3, kerf: 0.15 }, fit: 0 }

  it('cuts a sphere into two sets of numbered slices', () => {
    const form = makeSliceForm(BASE)
    expect(form.slices.map((s) => s.name)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'b1', 'b2', 'b3', 'b4', 'b5'])
    expect(form.slices.every((s) => s.label.length > 0)).toBe(true)
    expect(form.size[0]).toBeCloseTo(120, 0)
  })

  it('slots the slices so that, put together, they do not cross', () => {
    const form = makeSliceForm(BASE)
    const a3 = form.slices.find((s) => s.name === 'A3')!
    const b3 = form.slices.find((s) => s.name === 'b3')!
    // in 3D, the slot in A3 and the slot in b3 together make room for each other along the line where they cross:
    // A3 is solid there below the middle, b3 above it
    const along = lineStretches(a3.face, b3.at)
    const across = lineStretches(b3.face, a3.at)
    const top = Math.max(...along.map((s) => s[1]))
    const bottom = Math.min(...across.map((s) => s[0]))
    expect(top).toBeLessThanOrEqual(bottom)
    expect(bottom - top).toBeLessThan(0.7)
  })

  it('lays the slices out on sheets with their numbers scored', () => {
    const form = makeSliceForm(BASE)
    const made = sliceSheets(form, 0.15, 0, { width: 498, height: 319, margin: 5, gap: 4 })
    expect(made.sheets.length).toBeGreaterThanOrEqual(1)
    const ids = made.sheets[0].group.children.map((c) => (c as { id?: string }).id)
    expect(ids).toEqual(['score', 'cut'])
    expect(made.sheets.reduce((n, s) => n + s.parts.length, 0)).toBe(10)
    expect(assembleSlices(form)).toHaveLength(10)
  })

  it('warns when a slice falls into pieces, and when the slices stand too close', () => {
    const torus = makeSliceForm({ ...BASE, shape: { builtIn: 'torus' } })
    expect(torus.warnings.join(' ')).toMatch(/falls into 2 pieces/)
    expect(() => makeSliceForm({ ...BASE, across: 40 })).toThrow(/closer than twice/)
  })

  it('draws numbers in segment figures', () => {
    expect(segmentText('A1', { x: 0, y: 0 }, 6)).toHaveLength(6 + 2)
  })
})

describe('slice regions', () => {
  it('slices of a cube STL overlap nothing they should not', () => {
    const form = makeSliceForm({ shape: { mesh: parseStl(cubeStl()), yUp: false }, size: 100, across: 3, along: 3, material: { thickness: 3, kerf: 0.1 }, fit: 0 })
    expect(form.slices).toHaveLength(6)
    expect(form.warnings.join(' ')).not.toMatch(/holes/)
    const a = form.slices[0].face
    expect(regionArea(overlap(a, a))).toBeGreaterThan(0)
  })
})
