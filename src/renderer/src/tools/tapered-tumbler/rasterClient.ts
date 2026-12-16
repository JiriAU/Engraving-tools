import type { Layout, LayoutInput } from '../../core/geometry/layout'
import type { RasterJob, RasterResult } from '../../core/raster/warp'
import type { Orientation } from '../../core/svg/serialize'
import { type Matrix, applyMatrix, invert, multiply, scale } from '../../core/svg/transform'
import type { FlatImage } from '../../core/svg/types'
import { MM_PER_INCH } from '../../core/svg/units'
import { type DecodedImage, getDecoded } from './images'
import type { WorkerRequest, WorkerResponse } from './workers/raster.worker'

type JobSettings = Omit<RasterJob, 'src' | 'srcWidth' | 'srcHeight'>

/** Largest output bitmap, in pixels. Beyond this the resolution is reduced. */
const MAX_PIXELS = 80_000_000

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (r: RasterResult) => void; reject: (e: Error) => void }>()
const sentSources = new Set<string>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./workers/raster.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data
    const entry = waiting.get(msg.id)
    if (!entry) return
    waiting.delete(msg.id)
    if (msg.ok) entry.resolve({ data: msg.data, width: msg.width, height: msg.height })
    else entry.reject(new Error(msg.error))
  }
  worker.onerror = (e) => {
    for (const entry of waiting.values()) entry.reject(new Error(e.message || 'The image worker stopped.'))
    waiting.clear()
  }
  return worker
}

function post(message: WorkerRequest): void {
  getWorker().postMessage(message)
}

/** Drop the pixels held by the worker, when new artwork is loaded. */
export function forgetSources(): void {
  if (!worker) return
  sentSources.clear()
  post({ type: 'forget' })
}

function runRaster(src: DecodedImage, job: JobSettings): Promise<RasterResult> {
  if (!sentSources.has(src.key)) {
    post({ type: 'source', key: src.key, data: src.data, width: src.width, height: src.height })
    sentSources.add(src.key)
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    post({ type: 'job', id, srcKey: src.key, job })
  })
}

function toDataUrl(result: RasterResult): string {
  const canvas = document.createElement('canvas')
  canvas.width = result.width
  canvas.height = result.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create the image.')
  // copy into a fresh array: ImageData needs a plain ArrayBuffer behind it
  const pixels = new Uint8ClampedArray(result.data.length)
  pixels.set(result.data)
  ctx.putImageData(new ImageData(pixels, result.width, result.height), 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Warp one image of the artwork. The result is an image node in output space
 * whose pixels line up with the canvas pixel grid at the given DPI.
 *
 * `image` is in design millimetres; `orientation` says how output space sits on the canvas.
 */
export async function warpImage(
  image: FlatImage,
  input: LayoutInput,
  layout: Layout,
  orientation: Orientation,
  dpi: number,
  supersample: number
): Promise<FlatImage | null> {
  const src = getDecoded(image.href)
  if (!src) return null

  // Where the image lands on the canvas: walk its outline through the warp.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const N = 32
  const visit = (ux: number, uy: number): void => {
    const d = applyMatrix(image.matrix, { x: ux, y: uy })
    const o = layout.map.eval(d.x, d.y)
    const c = applyMatrix(orientation.matrix, { x: o.u, y: o.v })
    minX = Math.min(minX, c.x)
    maxX = Math.max(maxX, c.x)
    minY = Math.min(minY, c.y)
    maxY = Math.max(maxY, c.y)
  }
  for (let i = 0; i <= N; i++) {
    const t = i / N
    visit(t, 0)
    visit(t, 1)
    visit(0, t)
    visit(1, t)
  }
  minX = Math.max(0, minX)
  minY = Math.max(0, minY)
  maxX = Math.min(orientation.width, maxX)
  maxY = Math.min(orientation.height, maxY)
  if (!(maxX > minX) || !(maxY > minY)) return null

  let ppmm = dpi / MM_PER_INCH
  const area = (maxX - minX) * (maxY - minY)
  if (area * ppmm * ppmm > MAX_PIXELS) ppmm = Math.sqrt(MAX_PIXELS / area)

  // Snap to the canvas pixel grid so a later rasterisation does not resample.
  const px0 = Math.floor(minX * ppmm)
  const py0 = Math.floor(minY * ppmm)
  const outWidth = Math.max(1, Math.ceil(maxX * ppmm) - px0)
  const outHeight = Math.max(1, Math.ceil(maxY * ppmm) - py0)
  const pixelToCanvas: Matrix = [1 / ppmm, 0, 0, 1 / ppmm, px0 / ppmm, py0 / ppmm]
  const canvasToOut = invert(orientation.matrix)

  const result = await runRaster(src, {
    layout: input,
    designToSrc: multiply(scale(src.width, src.height), invert(image.matrix)),
    outWidth,
    outHeight,
    pixelToOut: multiply(canvasToOut, pixelToCanvas),
    supersample
  })

  return {
    type: 'image',
    id: image.id,
    href: toDataUrl(result),
    opacity: image.opacity,
    matrix: multiply(canvasToOut, [outWidth / ppmm, 0, 0, outHeight / ppmm, px0 / ppmm, py0 / ppmm])
  }
}
