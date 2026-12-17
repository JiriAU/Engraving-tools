/** Building and saving the files the tool produces. */

import { boxIsEmpty } from '../../core/bezier/cubic'
import type { Layout } from '../../core/geometry/layout'
import { setPngDpi } from '../../core/raster/png'
import { replaceImages } from '../../core/svg/document'
import { contentBox } from '../../core/svg/flatten'
import { type Orientation, orient, serializeSvg } from '../../core/svg/serialize'
import { calibrationLine, designTemplate, envelopeFrameGroup } from '../../core/svg/template'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatImage } from '../../core/svg/types'
import { MM_PER_INCH } from '../../core/svg/units'
import { platform } from '../../platform'
import type { Pipeline } from './pipeline'
import { warpImage } from './rasterClient'
import type { Settings } from './store'

/** xTool Studio and XCS read SVG user units as 96 per inch. */
const LASER_DPI = 96

const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
const PNG_FILTER = [{ name: 'PNG image', extensions: ['png'] }]

function baseName(p: Pipeline): string {
  const pattern = p.layout?.variant === 'pattern'
  const name = p.artwork?.name ?? (pattern ? 'test-shape' : 'test-grid')
  const base = name.replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '_') || 'artwork'
  return pattern ? `${base}-pattern` : base
}

function mm(v: number): string {
  return String(+v.toFixed(2))
}

function describe(layout: Layout, o: Orientation): string {
  const tilt = ((layout.tilt * 180) / Math.PI).toFixed(2)
  // a pattern's file is as wide as the part of the turn it covers
  const covered = Math.round(((layout.bounds.uMax - layout.bounds.uMin) / (Math.PI * layout.dRef)) * 360)
  const what = layout.pattern
    ? `pattern of ${layout.pattern.count} shapes${covered < 360 ? ` over ${covered} deg of the tumbler` : ''}`
    : layout.variant
  return (
    `Engraving Tools - tapered tumbler, ${what}, ${layout.mapping} mapping. ` +
    `Size ${mm(o.width)} x ${mm(o.height)} mm. ` +
    `Rotary diameter ${mm(layout.dRef)} mm (perimeter ${mm(Math.PI * layout.dRef)} mm). Tilt ${tilt} deg.`
  )
}

export interface BuiltOutput {
  svg: string
  widthMm: number
  heightMm: number
}

/** The laser file: warped paths plus images warped at the export resolution, turned for the canvas. */
export async function buildOutput(p: Pipeline, s: Settings): Promise<BuiltOutput> {
  if (!p.layout || !p.input || !p.warpedVectors) throw new Error('There is nothing to export yet.')
  const o = orient(p.layout.bounds, s.output.rim, s.output.mirror)
  const done = new Map<FlatImage, FlatImage | null>()
  for (const image of p.pending) {
    done.set(image.node, await warpImage(image, p.input, p.layout.clip, o, s.output.pngDpi, 2))
  }
  const root = replaceImages(p.warpedVectors, (img) => done.get(img) ?? null)
  const svg = serializeSvg(root, {
    widthMm: o.width,
    heightMm: o.height,
    toCanvas: o.matrix,
    dpi: LASER_DPI,
    title: baseName(p),
    comment: describe(p.layout, o)
  })
  return { svg, widthMm: o.width, heightMm: o.height }
}

export async function exportSvg(p: Pipeline, s: Settings): Promise<string | null> {
  const out = await buildOutput(p, s)
  return platform.saveFile({
    title: 'Save distorted SVG',
    defaultName: `${baseName(p)}-tumbler.svg`,
    filters: SVG_FILTER,
    data: out.svg
  })
}

/** Draw an SVG into a bitmap at a given resolution. */
export async function rasterizeSvg(svg: string, widthMm: number, heightMm: number, dpi: number): Promise<Uint8Array> {
  const width = Math.max(1, Math.round((widthMm * dpi) / MM_PER_INCH))
  const height = Math.max(1, Math.round((heightMm * dpi) / MM_PER_INCH))
  if (width * height > 120_000_000) throw new Error('That image would be too large. Choose a lower DPI.')
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not create the image.')
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not create the image.')
    return setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function exportPng(p: Pipeline, s: Settings): Promise<string | null> {
  const out = await buildOutput(p, s)
  const png = await rasterizeSvg(out.svg, out.widthMm, out.heightMm, s.output.pngDpi)
  return platform.saveFile({
    title: 'Save distorted PNG',
    defaultName: `${baseName(p)}-tumbler-${s.output.pngDpi}dpi.png`,
    filters: PNG_FILTER,
    data: png
  })
}

/** The distorted frame, upright, for use as an envelope in the drawing program. */
export async function exportFrame(p: Pipeline, s: Settings): Promise<string | null> {
  if (!p.layout) return null
  const frame = envelopeFrameGroup(p.layout.map)
  if (!frame) throw new Error('The envelope frame is only available when the graphic sits on one section of the tumbler.')
  const box = contentBox(frame)
  if (boxIsEmpty(box)) return null
  const o = orient({ uMin: box.minX, uMax: box.maxX, vMin: box.minY, vMax: box.maxY }, 'up', false)
  const svg = serializeSvg(frame, {
    widthMm: o.width,
    heightMm: o.height,
    toCanvas: o.matrix,
    dpi: s.output.designDpi,
    title: 'Envelope frame',
    comment:
      `Envelope frame for artwork ${mm(p.layout.designW)} x ${mm(p.layout.designH)} mm. ` +
      `Rotary diameter ${mm(p.layout.dRef)} mm.`
  })
  return platform.saveFile({
    title: 'Save envelope frame',
    defaultName: `envelope-frame-${mm(p.layout.designW)}x${mm(p.layout.designH)}mm.svg`,
    filters: SVG_FILTER,
    data: svg
  })
}

/** A blank file at the artwork size, with guides. */
export async function exportTemplate(p: Pipeline, s: Settings): Promise<string | null> {
  if (!p.layout) return null
  const doc = designTemplate(p.layout)
  const svg = serializeSvg(doc.root, {
    widthMm: p.layout.designW,
    heightMm: p.layout.designH,
    toCanvas: IDENTITY,
    dpi: s.output.designDpi,
    title: 'Design template',
    comment: p.layout.pattern
      ? `Template ${mm(p.layout.designW)} x ${mm(p.layout.designH)} mm for one shape of a pattern on a tapered tumbler.`
      : `Design template ${mm(p.layout.designW)} x ${mm(p.layout.designH)} mm for a tapered tumbler (${p.layout.variant}).`
  })
  return platform.saveFile({
    title: 'Save design template',
    defaultName: `tumbler-${p.layout.pattern ? 'shape-' : ''}template-${mm(p.layout.designW)}x${mm(p.layout.designH)}mm.svg`,
    filters: SVG_FILTER,
    data: svg
  })
}

/** A line of known length around the tumbler, for measuring a roller rotary's real diameter. */
export async function exportCalibrationLine(length: number, s: Settings): Promise<string | null> {
  const group = calibrationLine(length)
  const o = orient({ uMin: 0, uMax: length, vMin: 0, vMax: 6 }, s.output.rim, s.output.mirror)
  const svg = serializeSvg(group, {
    widthMm: o.width,
    heightMm: o.height,
    toCanvas: o.matrix,
    dpi: LASER_DPI,
    title: 'Calibration line',
    comment: `Calibration line, ${mm(length)} mm long in the rotation direction.`
  })
  return platform.saveFile({
    title: 'Save calibration line',
    defaultName: `calibration-line-${mm(length)}mm.svg`,
    filters: SVG_FILTER,
    data: svg
  })
}
