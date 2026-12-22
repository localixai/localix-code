/**
 * An agent's calls in the window's pages, each from its start to its end: the pages it has reached,
 * marked as worked in from the moment it acts in them until it ends, and the person's stop of it,
 * given on any of those pages and ending the call wherever it is by then.
 */
import { pageWorkBegins } from '@localix-code/ui'

/** What the person's stop tells the agent. */
export const STOPPED =
  'the person stopped your work in this page; ask them before acting in it again'

/** One call under way. */
export class PageCall {
  private readonly pages = new Map<string, () => void>()
  private readonly stopping = new AbortController()

  /** The person's stop of this call. */
  get signal(): AbortSignal {
    return this.stopping.signal
  }

  /** The call acts in page `id` from here on; a stopped one acts in no other. */
  reach(id: string): void {
    if (!this.signal.aborted && !this.pages.has(id)) this.pages.set(id, pageWorkBegins(id))
  }

  has(id: string): boolean {
    return this.pages.has(id)
  }

  stop(): void {
    this.stopping.abort(new Error(STOPPED))
  }

  /** The call ended: none of its pages is marked by it any more. */
  end(): void {
    for (const unmark of this.pages.values()) unmark()
  }
}

/** The calls under way in the window. */
export class PageCalls {
  private readonly running = new Set<PageCall>()

  /** `work` as a call of its own, however it ends. */
  async run<T>(work: (call: PageCall) => Promise<T>): Promise<T> {
    const call = new PageCall()
    this.running.add(call)
    try {
      return await work(call)
    } finally {
      this.running.delete(call)
      call.end()
    }
  }

  /** The person stopped the agent in page `id`: every call that reached it ends. */
  stop(id: string): void {
    for (const call of this.running) if (call.has(id)) call.stop()
  }
}

/** `work`, or why the person stopped it as soon as they do. */
export function untilStopped<T>(work: Promise<T>, stop: AbortSignal): Promise<T> {
  return new Promise((done, fail) => {
    const end = () => fail(stop.reason)
    if (stop.aborted) end()
    stop.addEventListener('abort', end)
    work.then(done, fail).finally(() => stop.removeEventListener('abort', end))
  })
}
