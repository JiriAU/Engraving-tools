/**
 * Writes the physical pixel size (the pHYs chunk) into a PNG, so software that
 * reads it imports the image at the right size in millimetres, and writes a
 * PNG of greys from its pixels.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

let crcTable: Uint32Array | null = null

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && SIGNATURE.every((b, i) => bytes[i] === b)
}

/** Returns a copy of the PNG with its resolution set to the given DPI. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (!isPng(png)) throw new Error('Not a PNG file')
  const ppm = Math.round(dpi / 0.0254)
  const data = new Uint8Array(9)
  const dv = new DataView(data.buffer)
  dv.setUint32(0, ppm)
  dv.setUint32(4, ppm)
  data[8] = 1 // unit: metre
  const phys = chunk('pHYs', data)

  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const parts: Uint8Array[] = [png.subarray(0, 8)]
  let pos = 8
  let inserted = false
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7])
    const end = pos + 12 + len
    if (type !== 'pHYs') parts.push(png.subarray(pos, end))
    // pHYs must come after IHDR and before the image data
    if (type === 'IHDR' && !inserted) {
      parts.push(phys)
      inserted = true
    }
    pos = end
  }
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** Read the DPI stored in a PNG, or null when it has none. */
export function getPngDpi(png: Uint8Array): number | null {
  if (!isPng(png)) return null
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let pos = 8
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7])
    if (type === 'pHYs' && png[pos + 16] === 1) return view.getUint32(pos + 8) * 0.0254
    pos += 12 + len
  }
  return null
}

/**
 * A PNG of greys, one byte a pixel from 0 black to 255 white, that says how
 * many of its pixels go in a millimetre. Nothing is changed on the way: the
 * pixels in the file are the pixels given, which matters for a picture made
 * of dots.
 */
export async function greyPng(pixels: Uint8Array, width: number, height: number, pixelsPerMm: number): Promise<Uint8Array> {
  if (!(width > 0) || !(height > 0) || pixels.length !== width * height) throw new Error('The picture and its size do not match.')
  const header = new Uint8Array(13)
  const hv = new DataView(header.buffer)
  hv.setUint32(0, width)
  hv.setUint32(4, height)
  header[8] = 8 // bits a pixel
  header[9] = 0 // greys
  const phys = new Uint8Array(9)
  const pv = new DataView(phys.buffer)
  const perMetre = Math.round(pixelsPerMm * 1000)
  pv.setUint32(0, perMetre)
  pv.setUint32(4, perMetre)
  phys[8] = 1 // unit: metre

  // every row starts with a byte that says it is stored as it is
  const rows = new Uint8Array((width + 1) * height)
  for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1)
  const packed = new Uint8Array(await new Response(new Blob([rows as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())

  const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', header), chunk('pHYs', phys), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
