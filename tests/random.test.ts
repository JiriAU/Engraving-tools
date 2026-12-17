import { describe, expect, it } from 'vitest'
import { hash01 } from '../src/renderer/src/core/random'

describe('repeatable random numbers', () => {
  it('gives the same number for the same inputs, in [0, 1)', () => {
    for (let i = 0; i < 2000; i++) {
      const v = hash01(12, i, 3)
      expect(v).toBe(hash01(12, i, 3))
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('is spread evenly', () => {
    const N = 20000
    const bins = new Array<number>(10).fill(0)
    let sum = 0
    for (let i = 0; i < N; i++) {
      const v = hash01(1, i, 0)
      sum += v
      bins[Math.floor(v * 10)]++
    }
    expect(sum / N).toBeCloseTo(0.5, 2)
    for (const b of bins) expect(Math.abs(b - N / 10)).toBeLessThan(N / 10 / 8)
  })

  it('gives unrelated numbers for neighbouring seeds, indexes and channels', () => {
    const N = 5000
    const correlation = (a: (i: number) => number, b: (i: number) => number): number => {
      let sa = 0
      let sb = 0
      let sab = 0
      let saa = 0
      let sbb = 0
      for (let i = 0; i < N; i++) {
        const x = a(i)
        const y = b(i)
        sa += x
        sb += y
        sab += x * y
        saa += x * x
        sbb += y * y
      }
      const cov = sab / N - (sa / N) * (sb / N)
      return cov / Math.sqrt((saa / N - (sa / N) ** 2) * (sbb / N - (sb / N) ** 2))
    }
    expect(Math.abs(correlation((i) => hash01(1, i, 0), (i) => hash01(1, i, 1)))).toBeLessThan(0.05)
    expect(Math.abs(correlation((i) => hash01(1, i, 0), (i) => hash01(2, i, 0)))).toBeLessThan(0.05)
    expect(Math.abs(correlation((i) => hash01(1, i, 0), (i) => hash01(1, i + 1, 0)))).toBeLessThan(0.05)
  })
})
