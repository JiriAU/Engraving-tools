import type { WorkerRequest, WorkerResponse } from './protocol'
import { server } from './serve'

/** The background worker: it runs the jobs of jobs.ts, in the order the window asks for them. */

const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage(m: WorkerResponse): void }
const serve = server()
// one at a time: a job that waits (for a picture to be encoded) does not let the next one start
let queue: Promise<void> = Promise.resolve()

scope.onmessage = (e) => {
  queue = queue.then(async () => {
    const answer = await serve(e.data)
    if (answer) scope.postMessage(answer)
  })
}
