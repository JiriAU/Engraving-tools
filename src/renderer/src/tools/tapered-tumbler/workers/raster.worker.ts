import { type RasterJob, warpRaster } from '../../../core/raster/warp'

/**
 * Raster warping off the main thread. Source images are sent once and kept
 * here, so a job only carries its settings.
 */

export type WorkerRequest =
  | { type: 'source'; key: string; data: Uint8ClampedArray; width: number; height: number }
  | { type: 'forget' }
  | { type: 'job'; id: number; srcKey: string; job: Omit<RasterJob, 'src' | 'srcWidth' | 'srcHeight'> }

export type WorkerResponse =
  | { id: number; ok: true; data: Uint8ClampedArray; width: number; height: number }
  | { id: number; ok: false; error: string }

const sources = new Map<string, { data: Uint8ClampedArray; width: number; height: number }>()

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
}

scope.onmessage = (e) => {
  const msg = e.data
  if (msg.type === 'source') {
    sources.set(msg.key, { data: msg.data, width: msg.width, height: msg.height })
    return
  }
  if (msg.type === 'forget') {
    sources.clear()
    return
  }
  try {
    const src = sources.get(msg.srcKey)
    if (!src) throw new Error('Image data is missing.')
    const result = warpRaster({ ...msg.job, src: src.data, srcWidth: src.width, srcHeight: src.height })
    scope.postMessage({ id: msg.id, ok: true, data: result.data, width: result.width, height: result.height }, [
      result.data.buffer
    ])
  } catch (err) {
    scope.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
