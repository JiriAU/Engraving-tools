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
