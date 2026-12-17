/** Decoded pixels for every image in the loaded artwork, keyed by the image's href. */

export interface DecodedImage {
  /** short id used to refer to the pixels in the raster worker */
  key: string
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Longest side kept when decoding; larger images are scaled down to save memory. */
const MAX_SIDE = 6000

const cache = new Map<string, DecodedImage>()
/** smaller versions of the decoded images, by href and by how many times smaller */
const reduced = new Map<string, Map<number, DecodedImage>>()
/** small stand-ins for drawing an image many times in a preview, by href */
const thumbs = new Map<string, string>()
let counter = 0

export function getDecoded(href: string): DecodedImage | undefined {
  return cache.get(href)
}

export function clearDecoded(): void {
  cache.clear()
  reduced.clear()
  thumbs.clear()
}

/** Drop the pixels of every image that is no longer part of the loaded artwork. */
export function pruneDecoded(keep: Set<string>): void {
  for (const href of [...cache.keys()]) {
    if (!keep.has(href)) {
      cache.delete(href)
      reduced.delete(href)
      thumbs.delete(href)
    }
  }
}

/**
 * The image made `factor` times smaller, for drawing it small. The warp reads
 * four source pixels per sample, so a large photo drawn a few millimetres wide
 * would otherwise skip most of its pixels and look jagged.
 */
export function getReduced(href: string, factor: number): DecodedImage | undefined {
  const full = cache.get(href)
  if (!full || factor <= 1) return full
  let levels = reduced.get(href)
  if (!levels) {
    levels = new Map()
    reduced.set(href, levels)
  }
  const hit = levels.get(factor)
  if (hit) return hit
  const width = Math.max(1, Math.round(full.width / factor))
  const height = Math.max(1, Math.round(full.height / factor))
  const from = document.createElement('canvas')
  from.width = full.width
  from.height = full.height
  const to = document.createElement('canvas')
  to.width = width
  to.height = height
  const fromCtx = from.getContext('2d')
  const toCtx = to.getContext('2d', { willReadFrequently: true })
  if (!fromCtx || !toCtx) return full
  // copy into a fresh array: ImageData needs a plain ArrayBuffer behind it
  const pixels = new Uint8ClampedArray(full.data.length)
  pixels.set(full.data)
  fromCtx.putImageData(new ImageData(pixels, full.width, full.height), 0, 0)
  toCtx.imageSmoothingQuality = 'high'
  toCtx.drawImage(from, 0, 0, width, height)
  const small: DecodedImage = { key: `${full.key}/${factor}`, width, height, data: toCtx.getImageData(0, 0, width, height).data }
  levels.set(factor, small)
  return small
}

export async function decodeImage(href: string): Promise<DecodedImage> {
  const hit = cache.get(href)
  if (hit) return hit
  const img = new Image()
  img.src = href
  try {
    await img.decode()
  } catch {
    throw new Error('An image in the artwork could not be read.')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Could not read the image.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  const decoded: DecodedImage = {
    key: `img-${++counter}`,
    width,
    height,
    data: ctx.getImageData(0, 0, width, height).data
  }
  cache.set(href, decoded)
  return decoded
}

/** Longest side of a preview stand-in, in pixels. */
const THUMB_SIDE = 256

/**
 * A small version of an image as a data URL. A pattern can show one image a
 * hundred times; writing the full file into the preview each time would make
 * it very slow. Returns the href itself when the image is already small.
 */
export function previewHref(href: string): string {
  const hit = thumbs.get(href)
  if (hit) return hit
  const full = cache.get(href)
  if (!full) return href
  const factor = Math.max(full.width, full.height) / THUMB_SIDE
  let out = href
  const small = factor > 1.5 ? getReduced(href, factor) : undefined
  if (small && small !== full) {
    const canvas = document.createElement('canvas')
    canvas.width = small.width
    canvas.height = small.height
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const pixels = new Uint8ClampedArray(small.data.length)
      pixels.set(small.data)
      ctx.putImageData(new ImageData(pixels, small.width, small.height), 0, 0)
      out = canvas.toDataURL('image/png')
    }
  }
  thumbs.set(href, out)
  return out
}

export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif'
  if (b.length > 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp'
  return null
}

export function bytesToDataUrl(bytes: Uint8Array, type: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.readAsDataURL(new Blob([bytes as BlobPart], { type }))
  })
}
