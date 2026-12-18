/**
 * The part of a photo that is kept. A crop is given in shares of the photo,
 * 0 to 1 across and down, so it does not depend on how large the photo is.
 */

export interface Crop {
  x: number
  y: number
  w: number
  h: number
}

export const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 }

/** Where a crop is held while it is dragged: its middle, an edge, or a corner. */
export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

/** No side of a crop gets shorter than this share of the photo. */
export const LEAST_CROP = 0.02

/**
 * The largest part in the middle of a photo that has a shape (width over
 * height). `photo` is the photo's own shape. With no shape, the whole photo.
 */
export function cropToShape(photo: number, shape: number | null): Crop {
  if (!shape || !(shape > 0) || !(photo > 0)) return { ...WHOLE }
  // the shape in shares of the photo: a square on a wide photo is narrower than it is high
  const r = shape / photo
  const w = Math.min(1, r)
  const h = w / r
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }
}

/** Width over height of the kept part, for a photo of the given shape. */
export function shapeOfCrop(crop: Crop, photo: number): number {
  return (crop.w * photo) / crop.h
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * A crop after one of its handles was dragged by (dx, dy), in shares of the
 * photo, from where the drag began. The crop stays inside the photo. With
 * `shape` (width over height) and the photo's own shape given, a corner keeps
 * the crop in that shape; edges then cannot be dragged.
 */
export function dragCrop(start: Crop, handle: Handle, dx: number, dy: number, shape: number | null = null, photo = 1): Crop {
  if (handle === 'move') {
    return { ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) }
  }
  const east = handle.includes('e')
  const west = handle.includes('w')
  const north = handle.includes('n')
  const south = handle.includes('s')
  const r = shape && shape > 0 && photo > 0 ? shape / photo : null

  if (r !== null) {
    if (!(east || west) || !(north || south)) return { ...start }
    // the corner across from the dragged one stays where it is
    const ax = east ? start.x : start.x + start.w
    const ay = south ? start.y : start.y + start.h
    const roomW = east ? 1 - ax : ax
    const roomH = south ? 1 - ay : ay
    const wantW = start.w + (east ? dx : -dx)
    const wantH = start.h + (south ? dy : -dy)
    // follow whichever way the pointer went further
    let w = Math.max(wantW, wantH * r, LEAST_CROP, LEAST_CROP * r)
    w = Math.min(w, roomW, roomH * r)
    const h = w / r
    return { x: east ? ax : ax - w, y: south ? ay : ay - h, w, h }
  }

  let { x, y, w, h } = start
  if (east) w = clamp(start.w + dx, LEAST_CROP, 1 - start.x)
  if (west) {
    x = clamp(start.x + dx, 0, start.x + start.w - LEAST_CROP)
    w = start.x + start.w - x
  }
  if (south) h = clamp(start.h + dy, LEAST_CROP, 1 - start.y)
  if (north) {
    y = clamp(start.y + dy, 0, start.y + start.h - LEAST_CROP)
    h = start.y + start.h - y
  }
  return { x, y, w, h }
}
