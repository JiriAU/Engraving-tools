/**
 * The messages between the window and the background worker. Kept apart from the jobs so that the
 * window's side does not pull in the code of every job.
 */

/**
 * A large value that the worker keeps, so that it is sent once and not with every request: a
 * photo, or the bytes of a font. Made with keep() and only allowed at the top of a job's input.
 */
export interface Kept<T> {
  readonly kept: number
  /** never present: only ties the reference to the type of what it stands for */
  readonly __type?: T
}

export type WorkerRequest =
  | { type: 'keep'; id: number; value: unknown }
  | { type: 'forget'; id: number }
  | { type: 'run'; id: number; job: string; input: Record<string, unknown> }

export type WorkerResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }

export function isKept(v: unknown): v is Kept<unknown> {
  return typeof v === 'object' && v !== null && typeof (v as { kept?: unknown }).kept === 'number' && Object.keys(v).length === 1
}
