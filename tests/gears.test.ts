import { describe, expect, it } from 'vitest'
import { type GearOptions, gearPieces, gearRing, makeGears, meshTurns, rackRing } from '../src/renderer/src/core/gears/gears'
import { type Region, grow, overlap, regionArea } from '../src/renderer/src/core/shape/region'

const BASE: GearOptions = { module: 3, pressure: 20, backlash: 0.2, gears: [{ teeth: 18 }, { teeth: 36 }], hole: 6.2, rack: null, plateHole: 6 }

const turned = (region: Region, a: number, dx: number, dy = 0): Region =>
  region.map((ring) => ring.map((p) => ({ x: dx + p.x * Math.cos(a) - p.y * Math.sin(a), y: dy + p.x * Math.sin(a) + p.y * Math.cos(a) })))

describe('gears', () => {
  it('reaches a module beyond the pitch circle and 1.25 modules inside it', () => {
    const ring = gearRing(3, 18, 20, 0)
    const radii = ring.map((p) => Math.hypot(p.x, p.y))
    expect(Math.max(...radii)).toBeCloseTo(27 + 3, 6)
    expect(Math.min(...radii)).toBeCloseTo(27 - 3.75, 6)
  })

  it('makes teeth half the pitch thick on the pitch circle, less half the backlash', () => {
    for (const backlash of [0, 0.4]) {
      const ring = gearRing(3, 18, 20, backlash)
      // the tooth along +x: where its flanks cross the pitch circle
      const r = 27
      const crossings: number[] = []
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        const ra = Math.hypot(a.x, a.y) - r
        const rb = Math.hypot(b.x, b.y) - r
        if (ra * rb < 0 && a.x > 0 && Math.abs(Math.atan2(a.y, a.x)) < 0.15) {
          const t = ra / (ra - rb)
          crossings.push(Math.atan2(a.y + (b.y - a.y) * t, a.x + (b.x - a.x) * t))
        }
      }
      expect(crossings).toHaveLength(2)
      const thick = Math.abs(crossings[1] - crossings[0]) * r
      expect(thick).toBeCloseTo((Math.PI * 3) / 2 - backlash / 2, 1)
    }
  })

  it('puts the centres m (z1 + z2) / 2 apart, and meshes without the teeth crossing', () => {
    const g = makeGears(BASE)
    expect(g.distances).toEqual([81])
    expect(g.ratio).toBe(2)
    for (const deg of [0, 7, 13, 22]) {
      const { turns } = meshTurns(g, (deg * Math.PI) / 180)
      const a = turned(g.gears[0].face, turns[0], 0)
      const b = turned(g.gears[1].face, turns[1], 81)
      expect(regionArea(overlap(a, b))).toBeLessThan(1e-3)
      // with backlash they do not touch, but close to: grown by the backlash they do
      expect(regionArea(overlap(grow(a, 0.2), b))).toBeGreaterThan(0)
    }
  })

  it('meshes a train of three, turning each the other way', () => {
    const g = makeGears({ ...BASE, gears: [{ teeth: 12 }, { teeth: 20 }, { teeth: 15 }] })
    expect(g.distances).toEqual([48, 52.5])
    const { turns } = meshTurns(g, 0.3)
    const faces = g.gears.map((gear, i) => turned(gear.face, turns[i], gear.x))
    expect(regionArea(overlap(faces[0], faces[1]))).toBeLessThan(1e-3)
    expect(regionArea(overlap(faces[1], faces[2]))).toBeLessThan(1e-3)
    expect(g.warnings.join(' ')).toMatch(/fewer than 18 teeth/)
  })

  it('makes a rack that meshes with the first gear', () => {
    const g = makeGears({ ...BASE, rack: { teeth: 8, height: 10 } })
    expect(g.rack!.length).toBeCloseTo(8 * Math.PI * 3)
    const ring = rackRing(3, 8, 20, 0.2, 10)
    expect(Math.max(...ring.map((p) => p.y))).toBeCloseTo(3)
    for (const deg of [0, 9]) {
      const { turns, rack } = meshTurns(g, (deg * Math.PI) / 180)
      const gear = turned(g.gears[0].face, turns[0], 0)
      const p = Math.PI * 3
      const r = turned(g.rack!.face, 0, rack - 4 * p, -27)
      expect(regionArea(overlap(gear, r))).toBeLessThan(1e-3)
      expect(regionArea(overlap(grow(gear, 0.25), r))).toBeGreaterThan(0)
    }
  })

  it('draws a plate with a hole at each centre, and every part for the kerf', () => {
    const g = makeGears(BASE)
    expect(g.plate).not.toBeNull()
    const pieces = gearPieces(g, 0.2)
    expect(pieces.map((p) => p.name)).toEqual(['Gear 1, 18 teeth', 'Gear 2, 36 teeth', 'Plate'])
    expect(pieces[0].width).toBeCloseTo(60.2, 1)
  })

  it('says what is wrong in words', () => {
    expect(() => makeGears({ ...BASE, gears: [{ teeth: 4 }] })).toThrow(/from 6 to 200 teeth/)
    expect(() => makeGears({ ...BASE, hole: 40 })).toThrow(/hole in gear 1/)
    expect(() => makeGears({ ...BASE, pressure: 45 })).toThrow(/pressure angle/)
  })
})
