/**
 * A small copy of a photo, as a JPEG data URL, for keeping inside a data file.
 * A phone photo of several megabytes becomes roughly a hundred kilobytes.
 */
export async function shrinkPhoto(bytes: Uint8Array, maxSide = 900, quality = 0.82): Promise<string> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart]))
  } catch {
    throw new Error('That file is not a picture this app can read. Use a JPG or PNG.')
  }
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * k))
  canvas.height = Math.max(1, Math.round(bitmap.height * k))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The picture could not be made smaller.')
  // a white ground, so transparent PNGs do not turn black as JPEG
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', quality)
}

/** Reads a picture file. Throws, in words for the user, when it is not a picture. */
export async function readPicture(bytes: Uint8Array): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(new Blob([bytes as BlobPart]))
  } catch {
    throw new Error('That file is not a picture this app can read. Use a JPG or PNG.')
  }
}

/**
 * The middle of a picture, cut to a shape (width over height), as a JPEG data
 * URL no more than `maxWidth` pixels wide: what fills a box of that shape when
 * the picture has another.
 */
export function cropToShape(bitmap: ImageBitmap, shape: number, maxWidth: number, quality = 0.92): string {
  const wide = bitmap.width / bitmap.height > shape
  const sw = wide ? bitmap.height * shape : bitmap.width
  const sh = wide ? bitmap.height : bitmap.width / shape
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(Math.min(maxWidth, sw)))
  canvas.height = Math.max(1, Math.round(canvas.width / shape))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The picture could not be cut to shape.')
  // a white ground, so the clear parts of a PNG are left unengraved
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}
