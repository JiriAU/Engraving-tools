// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import { encodeQr } from '../src/renderer/src/core/qr/encode'
import { countPaths, flattenSvg } from '../src/renderer/src/core/svg/flatten'
import { parseSvg } from '../src/renderer/src/core/svg/parse'
import type { FlatPath } from '../src/renderer/src/core/svg/types'
import { qrArtwork, qrKey } from '../src/renderer/src/tools/tapered-tumbler/qr'

describe('a QR code as artwork', () => {
  it('carries itself as an SVG file that opens as the same drawing, so a project can hold it', () => {
    const qr = encodeQr('https://example.com/a', 'H')
    const made = qrArtwork(qr, 'background', qrKey('https://example.com/a', 'H', 'background'))
    expect(made.name).toBe('QR code.svg')
    expect(made.generated).toMatchObject({ kind: 'qr', squares: qr.size })

    const text = new TextDecoder().decode(made.bytes)
    const opened = flattenSvg(parseSvg(text))
    const side = qr.size + 8
    expect(opened.artboard).toEqual({ x: 0, y: 0, width: side, height: side })
    expect(opened.physicalMm).toEqual({ width: side, height: side })
    expect(opened.diagnostics).toEqual([])
    expect(countPaths(opened.root)).toEqual(made.stats)
    const box = (doc: typeof opened): number[] => {
      const b = extendBox(emptyBox(), (doc.root.children[0] as FlatPath).subpaths ?? [])
      return [b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(6))
    }
    // engraving the background fills the whole square, border included
    expect(box(made.doc)).toEqual([0, 0, side, side])
  })
})
