/**
 * A connection's Git reads, joined while under way: readers of one window that know nothing of
 * each other (the chips over the composer, the Git view, the project's tree) each ask a project's
 * `git/status` as a connection is made, and through a phone's link each answer is the project's
 * whole list of changed files. Asked the same thing at once, they share one call and its answer.
 * Nothing is kept past the answer (what is kept while a project is watched is `kept-reads.ts`'s),
 * and a read asked after localixd told a change, or on a new connection, is a call of its own:
 * it never takes an answer asked before it.
 */
import type { Request } from './daemon-files.ts'
import type { HostNotes } from './host-notes.ts'

/** The reads that may be joined: they change nothing, and their answers are large. */
const JOINED = new Set(['_ai.localix/git/status', '_ai.localix/git/repositories'])

export function joinedReads(
  request: Request,
  notes: Pick<HostNotes, 'onFilesChanged' | 'onConnected'>,
): Request {
  const flights = new Map<string, Promise<unknown>>()
  const forget = () => flights.clear()
  notes.onFilesChanged(forget)
  notes.onConnected(forget)
  const ask = request as (method: string, params: unknown) => Promise<unknown>
  return ((method: string, params: unknown) => {
    if (!JOINED.has(method)) return ask(method, params)
    const key = `${method} ${JSON.stringify(params)}`
    const under = flights.get(key)
    if (under !== undefined) return under
    const flight = ask(method, params).finally(() => {
      if (flights.get(key) === flight) flights.delete(key)
    })
    flights.set(key, flight)
    return flight
  }) as Request
}
