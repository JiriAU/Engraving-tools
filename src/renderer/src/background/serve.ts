import { JOBS, type JobName } from './jobs'
import { type WorkerRequest, type WorkerResponse, isKept } from './protocol'

/**
 * The worker's side: it holds the kept values and runs the jobs it is asked for. Apart from the
 * worker file so that tests can run it in their own thread.
 */
export function server(): (msg: WorkerRequest) => Promise<WorkerResponse | null> {
  const kept = new Map<number, unknown>()
  return async (msg) => {
    if (msg.type === 'keep') {
      kept.set(msg.id, msg.value)
      return null
    }
    if (msg.type === 'forget') {
      kept.delete(msg.id)
      return null
    }
    try {
      const input: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(msg.input)) {
        if (!isKept(v)) input[k] = v
        else if (kept.has(v.kept)) input[k] = kept.get(v.kept)
        else throw new Error('The background worker lost part of the request. Try again.')
      }
      const run = Object.hasOwn(JOBS, msg.job) ? (JOBS[msg.job as JobName] as unknown as (input: unknown) => unknown) : null
      if (!run) throw new Error(`There is no background job called ${msg.job}.`)
      return { id: msg.id, ok: true, value: await run(input) }
    } catch (err) {
      return { id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
}
