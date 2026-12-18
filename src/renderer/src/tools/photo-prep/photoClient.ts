import type { LineArt, LineArtSettings } from '../../core/lineart'
import type { Dots } from '../../core/raster/dither'
import type { Sharpen, Tone } from '../../core/raster/grey'
import type { PhotoRequest, PhotoResponse } from './workers/photo.worker'

/** What is done to the photo: its tone, the sharpening, and the dots, or null to keep the greys. */
export interface PhotoJob {
  tone: Tone
  sharpen: Sharpen
  dots: Dots | null
}

/** The photo as it is written to a file: one byte a pixel, 0 where the laser burns. */
export interface PhotoResult {
  pixels: Uint8Array
  width: number
  height: number
  /** the share that is engraved, 0 to 1 */
  inked: number
}

type Answer = Extract<PhotoResponse, { ok: true }>

let worker: Worker | null = null
let nextId = 1
let version = 0
const waiting = new Map<number, { resolve: (r: Answer) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./workers/photo.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<PhotoResponse>) => {
    const msg = e.data
    const entry = waiting.get(msg.id)
    if (!entry) return
    waiting.delete(msg.id)
    if (msg.ok) entry.resolve(msg)
    else entry.reject(new Error(msg.error))
  }
  worker.onerror = (e) => {
    for (const entry of waiting.values()) entry.reject(new Error(e.message || 'The photo worker stopped.'))
    waiting.clear()
  }
  return worker
}

type Ask = PhotoRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

function ask(request: Ask): Promise<Answer> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    getWorker().postMessage({ ...request, id } as PhotoRequest)
  })
}

/**
 * Give the worker the photo: RGBA, cut to its kept part, at the size it is
 * engraved at. Everything asked for afterwards is about this photo.
 */
export function setSource(data: Uint8ClampedArray, width: number, height: number): void {
  version++
  getWorker().postMessage({ type: 'source', version, data, width, height } satisfies PhotoRequest, [data.buffer])
}

/**
 * One request of a kind is worked on at a time and only the newest one waits. A slider that is
 * dragged asks many times a second; answers to questions nobody is waiting for any more are skipped.
 * The answer is null when a newer request has overtaken this one.
 */
function newestOnly<J, R>(work: (job: J) => Promise<R | null>): (job: J) => Promise<R | null> {
  let busy = false
  let next: { job: J; resolve: (r: R | null) => void; reject: (e: Error) => void } | null = null
  const pump = (): void => {
    if (busy || !next) return
    const { job, resolve, reject } = next
    next = null
    busy = true
    work(job)
      .then(resolve, reject)
      .finally(() => {
        busy = false
        pump()
      })
  }
  return (job) =>
    new Promise((resolve, reject) => {
      next?.resolve(null)
      next = { job, resolve, reject }
      pump()
    })
}

/** The photo with these settings. Resolves to null when a newer request has overtaken this one. */
export const render = newestOnly<PhotoJob, PhotoResult>(async (job) => {
  const r = await ask({ type: 'render', ...job })
  // an answer about a photo that has been replaced since is of no use
  return r.kind === 'render' && r.version === version ? { pixels: r.pixels, width: r.width, height: r.height, inked: r.inked } : null
})

/** What line art is made from: the photo's tone, the size it is engraved at, and the marks. */
export interface MarksJob {
  tone: Tone
  sharpen: Sharpen
  widthMm: number
  heightMm: number
  settings: LineArtSettings
}

/** The photo as line art. Resolves to null when a newer request has overtaken this one. */
export const marks = newestOnly<MarksJob, LineArt>(async (job) => {
  const r = await ask({ type: 'marks', ...job })
  return r.kind === 'marks' && r.version === version ? r.art : null
})

/** Black and white points that use the photo's whole range. */
export async function findLevels(): Promise<{ black: number; white: number }> {
  const r = await ask({ type: 'levels' })
  if (r.kind !== 'levels') throw new Error('The photo could not be measured.')
  return { black: r.black, white: r.white }
}

/** The adjusted photo as greys, RGBA with its clear parts kept, before any dots are made. */
export async function greys(job: Omit<PhotoJob, 'dots'>): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const r = await ask({ type: 'greys', ...job })
  if (r.kind !== 'greys' || r.version !== version) throw new Error('The photo changed while it was being prepared. Try again.')
  return { data: r.data, width: r.width, height: r.height }
}
