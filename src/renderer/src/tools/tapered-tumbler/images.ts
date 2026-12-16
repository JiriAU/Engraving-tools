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
let counter = 0

export function getDecoded(href: string): DecodedImage | undefined {
  return cache.get(href)
}

export function clearDecoded(): void {
  cache.clear()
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
