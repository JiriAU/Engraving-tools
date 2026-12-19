import { describe, expect, it } from 'vitest'
import { FACES, type Face, type JointedPanel, type Vec3, jointedBox } from '../src/renderer/src/core/box/joints'
import { type Region, piecesOf, ringContains } from '../src/renderer/src/core/shape/region'

const inRegion = (region: Region, x: number, y: number): boolean => region.filter((ring) => ringContains(ring, { x, y })).length % 2 === 1

/** How many panels fill a point of space. */
function fills(panels: JointedPanel[], t: number, p: Vec3): number {
  let n = 0
  for (const panel of panels) {
    const d = FACES[panel.face]
    const depth = p[d.n] - panel.origin[d.n]
    if (depth < 0 || depth > t) continue
    if (inRegion(panel.region, p[d.u], p[d.v])) n++
  }
  return n
}

/** Points through the shell of the box, a little off any edge of a finger, in steps of `step`. */
function shellPoints(size: Vec3, t: number, step: number): Vec3[] {
  const out: Vec3[] = []
  const along = (len: number): number[] => {
    const xs: number[] = []
    for (let v = 0.37; v < len; v += step) xs.push(v)
    for (let v = 0.13; v < t; v += t / 4) xs.push(v, len - v)
    return xs
  }
  const [X, Y, Z] = size.map(along)
  for (const x of X) for (const y of Y) for (const z of Z) {
    const inShell = x < t || x > size[0] - t || y < t || y > size[1] - t || z < t || z > size[2] - t
    if (inShell) out.push([x, y, z])
  }
  return out
}

/** Which faces should fill a point: those whose slab holds it, where the face reaches. */
function wanted(faces: Face[], size: Vec3, t: number, p: Vec3, frontHeight = size[2]): boolean {
  return faces.some((f) => {
    const d = FACES[f]
    const inSlab = d.end === 0 ? p[d.n] < t : p[d.n] > size[d.n] - t
    return inSlab && (f !== 'front' || p[2] < frontHeight)
  })
}

const CASES: { name: string; faces: Face[]; frontHeight?: number }[] = [
  { name: 'an open box', faces: ['bottom', 'front', 'back', 'left', 'right'] },
  { name: 'a closed box', faces: ['bottom', 'top', 'front', 'back', 'left', 'right'] },
  { name: 'a carcass open at the front', faces: ['bottom', 'top', 'back', 'left', 'right'] },
  { name: 'a box with a lowered front', faces: ['bottom', 'front', 'back', 'left', 'right'], frontHeight: 52.5 },
  { name: 'a tray with no left', faces: ['bottom', 'front', 'back', 'right'] }
]

describe('a box of finger joints', () => {
  for (const c of CASES) {
    it(`fills every place once and only once: ${c.name}`, () => {
      const size: Vec3 = [120, 80, 70]
      const t = 3
      const made = jointedBox({ size, thickness: t, finger: 12, faces: c.faces, frontHeight: c.frontHeight })
      expect(made.panels.map((p) => p.face).sort()).toEqual([...c.faces].sort())
      for (const p of shellPoints(size, t, 1.7)) {
        const n = fills(made.panels, t, p)
        const expected = wanted(c.faces, size, t, p, c.frontHeight) ? 1 : 0
        if (n !== expected) throw new Error(`${n} panels at ${p.map((v) => v.toFixed(2)).join(', ')}, expected ${expected}`)
      }
    })

    it(`leaves every panel in one piece: ${c.name}`, () => {
      const made = jointedBox({ size: [120, 80, 70], thickness: 3, finger: 12, faces: c.faces, frontHeight: c.frontHeight })
      for (const panel of made.panels) expect(piecesOf(panel.region), panel.face).toHaveLength(1)
    })
  }

  it('evens the fingers out near the width asked for', () => {
    const made = jointedBox({ size: [200, 100, 60], thickness: 3, finger: 15, faces: ['bottom', 'front', 'back', 'left', 'right'] })
    expect(made.fingers.least).toBeGreaterThan(10)
    expect(made.fingers.most).toBeLessThan(22)
  })
})
