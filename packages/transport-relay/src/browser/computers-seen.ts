/**
 * The account's computers as the relay answers a watch of them (the server's `docs/RELAY.md`,
 * "Computers"): `GET …/computers` names the list's revision in its `Revision` header, and
 * `?wait=<revision>` is held until the list changes from it, then answered `200` with the list
 * and its new revision, or `304` with the same one at the relay's bound. One reader for the page
 * that asks through its session service (`session-asks.ts`) and the page that asks with its own
 * bearer (the app's `account-computers.ts`).
 */
import { RelayError, answered } from './relay.ts'

/** What one ask answered: the list's text (null: unchanged at `revision`, the relay's bound
 *  passed) and its revision (none from a relay that names none). */
export interface Seen {
  readonly text: string | null
  readonly revision: string | null
}

const NOT_MODIFIED = 304

/** The query a watch adds to the list's path: none for a read now. */
export const watchQuery = (wait: string | null): string =>
  wait === null ? '' : `?wait=${encodeURIComponent(wait)}`

/** Reads an answer to an ask made with `wait`; a refusal is the relay's, its status kept. */
export async function seenOf(answer: Response, wait: string | null): Promise<Seen> {
  const revision = answer.headers.get('revision')
  if (answer.status === NOT_MODIFIED) {
    const same = revision ?? wait
    if (same === null) throw new RelayError(NOT_MODIFIED, 'no revision')
    return { text: null, revision: same }
  }
  return { text: await answered(answer), revision }
}
