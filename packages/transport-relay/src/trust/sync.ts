/**
 * Catching a log up from the relay's pages (TERM-118, the plan's 3.1): a candidate is grown apart
 * from the accepted log, page by page, and taken only whole. The next page is asked after the
 * last entry checked, never after the end the relay names. A page must go on from there without a
 * gap, stay within the head it names, carry the same log as the genesis, and make progress while
 * it says more follow; the last one must end exactly at the head it names. A page that breaks any
 * of these is a relay not to believe (`bad_page`); a shorter, forked or other log is a conflict.
 */
import type { Crypto } from '../crypto/port.ts'
import type { Head } from './log.ts'
import type { Log } from './log.ts'
import { Conflict, NO_HEAD } from './log.ts'
import type { Page } from './page.ts'

export class BadPage extends Error {
  constructor(detail: string) {
    super(`bad_page: ${detail}`)
  }
}

/** Where a catch-up stands: the candidate so far, the heads pages named that it has not reached
 *  yet (each must hold when it does: a log that grew between pages still keeps its past), and
 *  whether the relay said it is whole. */
export interface Catching {
  readonly candidate: Log
  readonly pending: readonly Head[]
  readonly done: boolean
}

/** A catch-up from the accepted log. */
export const catchUp = (accepted: Log): Catching => ({
  candidate: accepted,
  pending: [],
  done: false,
})

/** The `after` of the next request: the last entry the candidate checked. */
export const nextAfter = (catching: Catching): bigint => catching.candidate.seq

const refuse = (detail: string): never => {
  throw new BadPage(detail)
}

function checkShape(candidate: Log, page: Page): void {
  const said = page.head
  page.entries.forEach((entry, at) => {
    if (entry.seq !== candidate.seq + 1n + BigInt(at))
      refuse('the page does not go on from the last entry checked')
  })
  const last = candidate.seq + BigInt(page.entries.length)
  if (last > said.seq) refuse('the page goes past the head it names')
  if (page.more && page.entries.length === 0) refuse('more follow, but the page brought none')
  if (page.more && last === said.seq) refuse('more follow after the head it names')
  if (!page.more && last !== said.seq) refuse('the last page ends before the head it names')
}

/** Each named head the candidate has reached must be the candidate's own at that place. The
 *  empty log's head (`seq` 0, no log yet) is where every log starts, so it holds for any. */
function heldHeads(candidate: Log, pending: readonly Head[]): Head[] {
  return pending.filter((head) => {
    if (head.seq > candidate.seq) return true
    const held =
      head.seq === 0n
        ? head.log === NO_HEAD.log && head.head === NO_HEAD.head
        : head.log === candidate.head.log && candidate.hashAt(head.seq) === head.head
    if (!held) throw new Conflict('forked')
    return false
  })
}

/**
 * The candidate grown by `page`. Throws `BadPage` for a page that breaks the rules above and
 * `Conflict` for a log that cannot continue ours (shorter, forked, another log, an entry refused).
 */
export async function acceptPage(
  crypto: Crypto,
  catching: Catching,
  page: Page,
): Promise<Catching> {
  if (catching.done) refuse('a page after the last one')
  let candidate = catching.candidate
  const ours = candidate.head.log
  if (page.head.seq < candidate.seq) throw new Conflict('shorter')
  if (ours !== null && page.head.log !== null && page.head.log !== ours)
    throw new Conflict('other_log')
  checkShape(candidate, page)
  for (const entry of page.entries) candidate = await candidate.append(crypto, entry)
  // A first load holds the genesis to the log id the page names.
  if (candidate.head.log !== page.head.log) throw new Conflict('other_log')
  const pending = heldHeads(candidate, [...catching.pending, page.head])
  return { candidate, pending, done: !page.more }
}
