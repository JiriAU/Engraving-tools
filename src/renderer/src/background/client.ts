import { useEffect, useRef, useState } from 'react'
import type { JobInput, JobName, JobOutput } from './jobs'
import { type Kept, type WorkerRequest, type WorkerResponse, isKept } from './protocol'

/**
 * The window's side of the background worker (see jobs.ts). Only types come from the jobs, so the
 * code of the jobs stays out of the window.
 */

/** How many kept values the worker holds at once; the oldest is let go first. */
const KEEP_AT_MOST = 12

interface Waiting {
  resolve: (value: unknown) => void
  reject: (e: Error) => void
}

export interface Channel {
  postMessage(message: WorkerRequest): void
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  terminate(): void
}

let makeWorker = (): Channel => new Worker(new URL('./maths.worker.ts', import.meta.url), { type: 'module' }) as unknown as Channel
let worker: Channel | null = null
let nextId = 1
const waiting = new Map<number, Waiting>()
/** what the worker holds, by id, the most recently used last: the worker forgets in the same order */
const held = new Map<number, true>()
const ids = new WeakMap<object, number>()
/** the values behind Kept, held loosely: a value nobody uses any more can go */
const keptValues = new Map<number, WeakRef<object>>()

/** For tests: run the jobs on another channel, such as one that answers in the same thread. */
export function useChannelForTests(make: () => Channel): void {
  worker?.terminate()
  worker = null
  held.clear()
  makeWorker = make
}

function getWorker(): Channel {
  if (worker) return worker
  const w = makeWorker()
  w.onmessage = (e) => {
    const msg = e.data
    const entry = waiting.get(msg.id)
    if (!entry) return
    waiting.delete(msg.id)
    if (msg.ok) entry.resolve(msg.value)
    else entry.reject(new Error(msg.error))
  }
  w.onerror = (e) => {
    // a worker that stopped is started afresh for the next request, without what it held
    for (const entry of waiting.values()) entry.reject(new Error(e.message || 'The background worker stopped.'))
    waiting.clear()
    held.clear()
    w.terminate()
    if (worker === w) worker = null
  }
  worker = w
  return w
}

/**
 * Mark a large value that does not change, such as a photo or a font file, to be sent to the worker
 * once and kept there. The same object gives the same Kept each time. Do not change it afterwards.
 */
export function keep<T extends object>(value: T): Kept<T> {
  let id = ids.get(value)
  if (id === undefined) {
    if (keptValues.size > 64) for (const [k, ref] of keptValues) if (!ref.deref()) keptValues.delete(k)
    id = nextId++
    ids.set(value, id)
    keptValues.set(id, new WeakRef(value))
  }
  return { kept: id }
}

/** Run a job in the background worker. */
export function runJob<N extends JobName>(job: N, input: JobInput<N>): Promise<JobOutput<N>> {
  const w = getWorker()
  for (const v of Object.values(input as unknown as Record<string, unknown>)) {
    if (!isKept(v)) continue
    if (held.has(v.kept)) {
      held.delete(v.kept)
      held.set(v.kept, true)
      continue
    }
    const value = keptValues.get(v.kept)?.deref()
    if (value === undefined) return Promise.reject(new Error('Part of the request is gone. Try again.'))
    w.postMessage({ type: 'keep', id: v.kept, value })
    held.set(v.kept, true)
    while (held.size > KEEP_AT_MOST) {
      const oldest = held.keys().next().value as number
      held.delete(oldest)
      w.postMessage({ type: 'forget', id: oldest })
    }
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject })
    w.postMessage({ type: 'run', id, job, input: input as unknown as Record<string, unknown> })
  })
}

export interface Background<N extends JobName> {
  /** the newest answer, kept on show while a newer one is worked out */
  value: JobOutput<N> | null
  /** the input that the value (or the error) answers */
  input: JobInput<N> | null
  error: string | null
  /** a newer input is being worked on */
  busy: boolean
}

/**
 * The answer of a job for an input, worked out in the background. While a new answer is made the
 * last one stays, and of the inputs given meanwhile only the newest is worked on: a slider that is
 * dragged does not queue up work. A null input clears the answer.
 *
 * The input is compared by identity: make it with useMemo.
 */
export function useBackground<N extends JobName>(job: N, input: JobInput<N> | null): Background<N> {
  const [state, setState] = useState<Background<N>>({ value: null, input: null, error: null, busy: input !== null })
  const pump = useRef<{ running: boolean; next: JobInput<N> | null | undefined; live: boolean }>({ running: false, next: undefined, live: true })

  useEffect(() => {
    const p = pump.current
    p.live = true
    return () => {
      p.live = false
    }
  }, [])

  useEffect(() => {
    const p = pump.current
    const go = (): void => {
      if (p.running || p.next === undefined || !p.live) return
      const wanted = p.next
      p.next = undefined
      if (wanted === null) {
        setState({ value: null, input: null, error: null, busy: false })
        return
      }
      p.running = true
      setState((s) => (s.busy ? s : { ...s, busy: true }))
      runJob(job, wanted).then(
        (value) => finish({ value, input: wanted, error: null }),
        (e: unknown) => finish({ value: null, input: wanted, error: e instanceof Error ? e.message : String(e) })
      )
    }
    const finish = (answer: Omit<Background<N>, 'busy'>): void => {
      p.running = false
      if (!p.live) return
      setState({ ...answer, busy: p.next !== undefined && p.next !== null })
      go()
    }
    p.next = input
    go()
  }, [job, input])

  return state
}
