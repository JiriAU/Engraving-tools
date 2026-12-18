import { type LineArt, type LineArtSettings, makeLineArt } from '../../../core/lineart'
import { type Dots, filePixels, inked } from '../../../core/raster/dither'
import { type GreyImage, type Sharpen, type Tone, adjust, autoLevels, inkOf, toGrey } from '../../../core/raster/grey'

/**
 * The work on a photo, off the main thread: its greys, its tone, sharpening,
 * and the dots or the line art. The photo is sent once, cut to its kept part
 * and at the size it is engraved at, and stays here; a request then only
 * carries the settings.
 */

export type PhotoRequest =
  | { type: 'source'; version: number; data: Uint8ClampedArray; width: number; height: number }
  | { type: 'render'; id: number; tone: Tone; sharpen: Sharpen; dots: Dots | null }
  | { type: 'levels'; id: number }
  | { type: 'greys'; id: number; tone: Tone; sharpen: Sharpen }
  | { type: 'marks'; id: number; tone: Tone; sharpen: Sharpen; widthMm: number; heightMm: number; settings: LineArtSettings }

export type PhotoResponse =
  | { id: number; ok: true; kind: 'render'; version: number; pixels: Uint8Array; width: number; height: number; inked: number }
  | { id: number; ok: true; kind: 'levels'; black: number; white: number }
  | { id: number; ok: true; kind: 'greys'; version: number; data: Uint8ClampedArray; width: number; height: number }
  | { id: number; ok: true; kind: 'marks'; version: number; art: LineArt }
  | { id: number; ok: false; error: string }

let source: { version: number; grey: GreyImage } | null = null
/** the photo with the last tone and sharpening asked for: choosing other dots does not make it again */
let adjusted: { key: string; grey: GreyImage } | null = null

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PhotoRequest>) => void) | null
  postMessage(message: PhotoResponse, transfer?: Transferable[]): void
}

function adjustedFor(tone: Tone, sharpen: Sharpen): { version: number; grey: GreyImage } {
  if (!source) throw new Error('There is no photo yet.')
  const key = JSON.stringify([source.version, tone, sharpen])
  if (adjusted?.key !== key) adjusted = { key, grey: adjust(source.grey, tone, sharpen) }
  return { version: source.version, grey: adjusted.grey }
}

scope.onmessage = (e) => {
  const msg = e.data
  if (msg.type === 'source') {
    source = { version: msg.version, grey: toGrey(msg.data, msg.width, msg.height) }
    adjusted = null
    return
  }
  try {
    if (msg.type === 'levels') {
      if (!source) throw new Error('There is no photo yet.')
      scope.postMessage({ id: msg.id, ok: true, kind: 'levels', ...autoLevels(source.grey) })
      return
    }
    const { version, grey } = adjustedFor(msg.tone, msg.sharpen)
    if (msg.type === 'greys') {
      // the photo as greys with its clear parts kept, for a tool that makes the dots itself later
      const data = new Uint8ClampedArray(grey.data.length * 4)
      for (let i = 0, p = 0; i < grey.data.length; i++, p += 4) {
        const v = Math.round(grey.data[i] * 255)
        data[p] = v
        data[p + 1] = v
        data[p + 2] = v
        data[p + 3] = grey.alpha ? Math.round(grey.alpha[i] * 255) : 255
      }
      scope.postMessage({ id: msg.id, ok: true, kind: 'greys', version, data, width: grey.width, height: grey.height }, [data.buffer])
      return
    }
    if (msg.type === 'marks') {
      const art = makeLineArt({ data: inkOf(grey), width: grey.width, height: grey.height }, msg.widthMm, msg.heightMm, msg.settings)
      scope.postMessage({ id: msg.id, ok: true, kind: 'marks', version, art })
      return
    }
    const pixels = filePixels(inkOf(grey), grey.width, grey.height, msg.dots)
    scope.postMessage({ id: msg.id, ok: true, kind: 'render', version, pixels, width: grey.width, height: grey.height, inked: inked(pixels) }, [pixels.buffer])
  } catch (err) {
    scope.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
