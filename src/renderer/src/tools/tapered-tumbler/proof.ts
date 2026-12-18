/**
 * Proof pictures: the 3D tumbler saved as a picture, as a sheet of four views, or as a
 * clip of it turning once. Each is drawn on a canvas of its own at the size asked for,
 * from the same scene as the preview, so the window and its zoom play no part in it.
 */

import * as THREE from 'three'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Layout } from '../../core/geometry/layout'
import {
  CLIP_RATE,
  FOUR_VIEWS,
  type PictureShape,
  SHEET_CELL_ASPECT,
  clipBitrate,
  clipPlan,
  frame,
  hoopPoints,
  pictureSize,
  sheetLayout,
  viewDirection,
  wordColour
} from '../../core/proof/view'
import { serializeGroupContent } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatGroup } from '../../core/svg/types'
import { type VideoColour, type VideoSample, mp4File } from '../../core/video/mp4'
import { webmFile } from '../../core/video/webm'
import { platform } from '../../platform'
import { CAMERA_FOV, type TumblerTexture, createTumblerScene, drawTexture, shapeTumbler, tumblerHoops, wearTexture } from './preview/stage'

export type ProofKind = 'picture' | 'sheet' | 'clip'
export type ProofBackground = 'clear' | 'white' | 'dark' | 'colour'
export type ClipFormat = 'mp4' | 'webm'

export interface ProofSettings {
  kind: ProofKind
  /** the longer side of a picture, in pixels */
  size: number
  shape: PictureShape
  background: ProofBackground
  /** the colour behind the tumbler when the background is a colour of the user's own */
  colour: string
  /** bring the whole tumbler into the picture; off keeps the zoom of the preview */
  fit: boolean
  /** width of a sheet of views, in pixels */
  sheetSize: number
  /** put the sizes and the flat design under the views */
  details: boolean
  /** the longer side of a clip, in pixels */
  clipSize: number
  /** seconds one turn takes */
  seconds: number
  format: ClipFormat
}

export const PROOF_DEFAULTS: ProofSettings = {
  kind: 'picture',
  size: 2000,
  shape: 'square',
  background: 'white',
  colour: '#d9dde3',
  fit: true,
  sheetSize: 3000,
  details: true,
  clipSize: 1080,
  seconds: 6,
  format: 'mp4'
}

export const PICTURE_SIZES = [1080, 2000, 3000, 4000]
export const SHEET_SIZES = [2000, 3000, 4000]
export const CLIP_SIZES = [720, 1080]
export const CLIP_SECONDS = [4, 6, 8, 12]

interface ProofStore extends ProofSettings {
  patch(change: Partial<ProofSettings>): void
}

const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)

/** How proofs are made. Preferences of the app, kept between runs. */
export const useProofSettings = create<ProofStore>()(
  persist(
    (set) => ({
      ...PROOF_DEFAULTS,
      patch: (change) => set(change)
    }),
    {
      name: 'engraving-tools:proof-image',
      version: 1,
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<ProofSettings>
        return {
          ...current,
          kind: oneOf(s.kind, ['picture', 'sheet', 'clip'] as const, current.kind),
          size: oneOf(s.size, PICTURE_SIZES, current.size),
          shape: oneOf(s.shape, ['square', 'upright', 'wide', 'tall'] as const, current.shape),
          background: oneOf(s.background, ['clear', 'white', 'dark', 'colour'] as const, current.background),
          colour: typeof s.colour === 'string' && /^#[0-9a-f]{6}$/i.test(s.colour) ? s.colour : current.colour,
          fit: typeof s.fit === 'boolean' ? s.fit : current.fit,
          sheetSize: oneOf(s.sheetSize, SHEET_SIZES, current.sheetSize),
          details: typeof s.details === 'boolean' ? s.details : current.details,
          clipSize: oneOf(s.clipSize, CLIP_SIZES, current.clipSize),
          seconds: oneOf(s.seconds, CLIP_SECONDS, current.seconds),
          format: oneOf(s.format, ['mp4', 'webm'] as const, current.format)
        }
      }
    }
  )
)

/** The words on a sheet belong to one job, so they are not kept between runs. */
export const useProofWords = create<{ customer: string; note: string; set(change: { customer?: string; note?: string }): void }>((set) => ({
  customer: '',
  note: '',
  set: (change) => set(change)
}))

/** The colour of a plain background; null for a see-through one. */
export function backgroundColour(s: Pick<ProofSettings, 'background' | 'colour'>): string | null {
  if (s.background === 'clear') return null
  if (s.background === 'white') return '#ffffff'
  if (s.background === 'dark') return '#181b20'
  return s.colour
}

/** What a proof is made from: the tumbler, what is on it, and its colour. */
export interface ProofSource {
  layout: Layout
  texture: TumblerTexture
  bodyColor: string
}

/** Where a picture is taken from. A distance of null brings the whole tumbler in. */
export interface Shot {
  turn: number
  height: number
  distance: number | null
}

interface Studio {
  canvas: HTMLCanvasElement
  shoot(shot: Shot): void
  close(): void
}

const SIDE_ROOM = 0.06

/** A tumbler on a canvas of its own, ready to be drawn from any side. */
async function openStudio(source: ProofSource, width: number, height: number, background: string | null): Promise<Studio> {
  const canvas = document.createElement('canvas')
  let renderer: THREE.WebGLRenderer
  try {
    // kept after drawing, so the picture can be read once the drawing is done
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
  } catch {
    throw new Error('The 3D picture could not be started on this computer.')
  }
  const limit = renderer.capabilities.maxTextureSize
  const largest = renderer.getContext().getParameter(renderer.getContext().MAX_RENDERBUFFER_SIZE) as number
  if (width > largest || height > largest) {
    renderer.dispose()
    throw new Error(`This computer draws pictures up to ${largest} pixels. Choose a smaller size.`)
  }
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  const tumbler = createTumblerScene()
  const close = (): void => {
    tumbler.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  try {
    if (background) tumbler.scene.background = new THREE.Color(background)
    else renderer.setClearColor(0x000000, 0)
    shapeTumbler(tumbler, source.layout)
    // a large picture shows more of the engraving than the preview's texture holds
    const textureWidth = Math.min(limit, Math.max(width, height) > 1600 ? 8192 : 4096)
    wearTexture(tumbler, await drawTexture(source.texture, source.bodyColor, textureWidth), renderer.capabilities.getMaxAnisotropy())
  } catch (e) {
    close()
    throw e
  }
  const points = hoopPoints(tumblerHoops(source.layout))
  const { camera, scene } = tumbler
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  return {
    canvas,
    shoot(shot) {
      const dir = viewDirection(shot.turn, shot.height)
      const framing =
        shot.distance === null
          ? frame(points, dir, { fov: CAMERA_FOV, aspect: width / height, margin: SIDE_ROOM })
          : { distance: shot.distance, target: [0, 0, 0] as [number, number, number] }
      camera.position.set(
        framing.target[0] + dir[0] * framing.distance,
        framing.target[1] + dir[1] * framing.distance,
        framing.target[2] + dir[2] * framing.distance
      )
      camera.lookAt(framing.target[0], framing.target[1], framing.target[2])
      camera.updateMatrixWorld()
      renderer.render(scene, camera)
    },
    close
  }
}

async function pngOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not make the picture.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** One picture of the tumbler, as a PNG. */
export async function proofPicture(source: ProofSource, s: ProofSettings, shot: Shot): Promise<Uint8Array> {
  const { width, height } = pictureSize(s.size, s.shape)
  const studio = await openStudio(source, width, height, backgroundColour(s))
  try {
    studio.shoot(s.fit ? { ...shot, distance: null } : shot)
    return await pngOf(studio.canvas)
  } finally {
    studio.close()
  }
}

/** What stands under the views of a sheet. */
export interface SheetWords {
  /** the customer's name, as a heading; empty for none */
  customer: string
  /** further lines: a note, the sizes */
  lines: string[]
  /** the flat design, drawn in the colour of the words; null to leave it out */
  flat: { group: FlatGroup; width: number; height: number } | null
}

async function drawFlat(ctx: CanvasRenderingContext2D, flat: NonNullable<SheetWords['flat']>, at: { x: number; y: number; w: number; h: number }, colour: string): Promise<void> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(at.w)}" height="${Math.ceil(at.h)}" viewBox="0 0 ${flat.width} ${flat.height}">` +
    `${serializeGroupContent(flat.group, IDENTITY, { recolor: colour, minStroke: flat.width / 400, decimals: 2 })}</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    ctx.drawImage(img, at.x, at.y, at.w, at.h)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Shorten a line until it fits, with an ellipsis for what was cut. */
function fitted(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

const SHEET_FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/** The four sides of the tumbler in a row, with words and the flat design under them, as a PNG. */
export async function proofSheet(source: ProofSource, s: ProofSettings, height: number, words: SheetWords): Promise<Uint8Array> {
  const background = backgroundColour(s)
  const ink = wordColour(background)
  const lineCount = (words.customer ? 1 : 0) + words.lines.length
  const layout = sheetLayout({
    width: s.sheetSize,
    views: FOUR_VIEWS.length,
    lines: lineCount,
    heading: words.customer !== '',
    flatAspect: words.flat ? words.flat.width / words.flat.height : null
  })
  const sheet = document.createElement('canvas')
  sheet.width = layout.width
  sheet.height = layout.height
  const ctx = sheet.getContext('2d')
  if (!ctx) throw new Error('Could not make the sheet.')
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, sheet.width, sheet.height)
  }

  const cellW = Math.round(layout.cells[0].w)
  const studio = await openStudio(source, cellW, Math.round(cellW / SHEET_CELL_ASPECT), null)
  try {
    FOUR_VIEWS.forEach((view, i) => {
      studio.shoot({ turn: view.turn, height, distance: null })
      const cell = layout.cells[i]
      ctx.drawImage(studio.canvas, cell.x, cell.y, cell.w, cell.h)
    })
  } finally {
    studio.close()
  }

  ctx.fillStyle = ink
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  ctx.font = `${layout.labelSize}px ${SHEET_FONT}`
  ctx.globalAlpha = 0.75
  FOUR_VIEWS.forEach((view, i) => ctx.fillText(view.label, layout.labels[i].x, layout.labels[i].y))
  ctx.globalAlpha = 1

  if (layout.words) {
    ctx.textAlign = 'left'
    let y = layout.words.y
    if (words.customer) {
      ctx.font = `600 ${layout.headingSize}px ${SHEET_FONT}`
      ctx.fillText(fitted(ctx, words.customer, layout.words.width), layout.words.x, y)
      y += layout.headingSize * 0.5 + layout.words.step
    }
    ctx.font = `${layout.lineSize}px ${SHEET_FONT}`
    for (const line of words.lines) {
      ctx.fillText(fitted(ctx, line, layout.words.width), layout.words.x, y)
      y += layout.words.step
    }
  }
  if (layout.flat && words.flat) await drawFlat(ctx, words.flat, layout.flat, ink)
  return pngOf(sheet)
}

/** The encoders tried for each kind of file, best first. */
const CLIP_CODECS: Record<ClipFormat, string[]> = {
  // H.264: High, Main, then Baseline, each at the level that takes a 1080 pixel square
  mp4: ['avc1.640028', 'avc1.4d0028', 'avc1.420028'],
  webm: ['vp09.00.40.08', 'vp8']
}

function encoderConfig(codec: string, width: number, height: number): VideoEncoderConfig {
  return {
    codec,
    width,
    height,
    bitrate: clipBitrate(width, height),
    framerate: CLIP_RATE,
    latencyMode: 'quality',
    // frames come out with their lengths in front, as an MP4 file stores them
    ...(codec.startsWith('avc1') ? { avc: { format: 'avc' as const } } : {})
  }
}

/** The encoder this computer has for a kind of file at a size; null when it has none. */
async function clipCodec(format: ClipFormat, width: number, height: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null
  for (const codec of CLIP_CODECS[format]) {
    try {
      if ((await VideoEncoder.isConfigSupported(encoderConfig(codec, width, height))).supported) return codec
    } catch {
      // an encoder that cannot answer is one that cannot be used
    }
  }
  return null
}

/** The kinds of file a clip can be saved as on this computer. */
export async function clipFormats(): Promise<ClipFormat[]> {
  const formats: ClipFormat[] = []
  for (const format of ['mp4', 'webm'] as const) {
    if (await clipCodec(format, 1080, 1080)) formats.push(format)
  }
  return formats
}

export class Stopped extends Error {
  constructor() {
    super('Stopped.')
  }
}

/** H.273 numbers for the names the encoder uses. */
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }
const TRANSFERS: Record<string, number> = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 }
const MATRICES: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 }

function colourOf(space: VideoColorSpaceInit | undefined): VideoColour | null {
  if (!space || !space.primaries || !space.transfer || !space.matrix) return null
  const primaries = PRIMARIES[space.primaries]
  const transfer = TRANSFERS[space.transfer]
  const matrix = MATRICES[space.matrix]
  if (primaries === undefined || transfer === undefined || matrix === undefined) return null
  return { primaries, transfer, matrix, fullRange: space.fullRange === true }
}

/**
 * A clip of the tumbler turning once. Every frame is drawn in its turn and given its
 * time in the clip, so the turn is even on a slow computer too; there it only takes
 * longer to make.
 */
export async function proofClip(
  source: ProofSource,
  s: ProofSettings,
  height: number,
  onProgress: (done: number, total: number) => void,
  stop: AbortSignal
): Promise<Uint8Array> {
  const { width, height: tall } = pictureSize(s.clipSize, s.shape)
  const codec = await clipCodec(s.format, width, tall)
  if (!codec) throw new Error('This computer cannot make that kind of clip.')
  // a clip has no see-through background
  const studio = await openStudio(source, width, tall, backgroundColour(s) ?? '#ffffff')
  const made: { samples: VideoSample[]; settings: Uint8Array | null; colour: VideoColour | null; failure: string | null } = {
    samples: [],
    settings: null,
    colour: null,
    failure: null
  }
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      made.samples.push({ data, key: chunk.type === 'key' })
      const config = meta?.decoderConfig
      const description = config?.description
      if (description && !made.settings) {
        // a copy of its own, whatever kind of buffer the encoder hands over
        made.settings = ArrayBuffer.isView(description)
          ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength).slice()
          : new Uint8Array(description).slice()
      }
      if (config?.colorSpace && !made.colour) made.colour = colourOf(config.colorSpace)
    },
    error(e) {
      made.failure = e.message
    }
  })
  try {
    encoder.configure(encoderConfig(codec, width, tall))
    const plan = clipPlan(s.seconds)
    const frameTime = 1_000_000 / CLIP_RATE
    for (let i = 0; i < plan.frames; i++) {
      if (stop.aborted) throw new Stopped()
      if (made.failure) break
      studio.shoot({ turn: plan.turnAt(i), height, distance: null })
      const picture = new VideoFrame(studio.canvas, { timestamp: Math.round(i * frameTime), duration: Math.round(frameTime), alpha: 'discard' })
      // a whole frame each second, so the clip can be wound
      encoder.encode(picture, { keyFrame: i % CLIP_RATE === 0 })
      picture.close()
      onProgress(i + 1, plan.frames)
      // let the window show the progress and the encoder catch up
      do {
        await new Promise((r) => setTimeout(r, 0))
      } while (encoder.encodeQueueSize > 3 && !made.failure && !stop.aborted)
    }
    if (!made.failure) await encoder.flush()
  } finally {
    if (encoder.state !== 'closed') encoder.close()
    studio.close()
  }
  if (made.failure || made.samples.length === 0) throw new Error('The clip could not be made on this computer. Try the other kind of file.')
  if (s.format === 'webm') {
    return webmFile({ codec: codec === 'vp8' ? 'V_VP8' : 'V_VP9', width, height: tall, rate: CLIP_RATE, colour: made.colour, samples: made.samples })
  }
  if (!made.settings) throw new Error('The clip could not be made on this computer. Try the other kind of file.')
  return mp4File({ width, height: tall, rate: CLIP_RATE, avcC: made.settings, colour: made.colour, samples: made.samples })
}

const PNG_FILTER = [{ name: 'PNG image', extensions: ['png'] }]

export function saveProofPicture(base: string, png: Uint8Array): Promise<string | null> {
  return platform.saveFile({ title: 'Save proof picture', defaultName: `${base}-proof.png`, filters: PNG_FILTER, data: png })
}

export function saveProofSheet(base: string, png: Uint8Array): Promise<string | null> {
  return platform.saveFile({ title: 'Save sheet of four views', defaultName: `${base}-four-views.png`, filters: PNG_FILTER, data: png })
}

export function saveProofClip(base: string, format: ClipFormat, clip: Uint8Array): Promise<string | null> {
  return platform.saveFile({
    title: 'Save turntable clip',
    defaultName: `${base}-turntable.${format}`,
    filters: [format === 'mp4' ? { name: 'MP4 video', extensions: ['mp4'] } : { name: 'WebM video', extensions: ['webm'] }],
    data: clip
  })
}
