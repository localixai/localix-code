/**
 * How every host's link reads a probe call's outcome, one policy for Chrome's tabs and the Mac's
 * pages: which of the probe's calls change the page, so are never made twice when their outcome
 * is unknown (their document went away while they ran, and they may have done their work before
 * it went), and what the agent is told then; a read that was lost, or found no probe, made once
 * more after the host's own step (Chrome puts the probe in again); what the page told kept per tab
 * until drained; the reply's `err` an error and its `ok` the value. The host gives only how one
 * call is made.
 */
import type { Notice } from './reading.ts'

/** The probe's calls that change the page. */
const MUTATING: ReadonlySet<string> = new Set(['act', 'keys', 'give'])

/** What a call that changes the page fails with when its page went away before it answered. */
export const unknownOutcome = (name: string): string =>
  `the page went on to another document while \`${name}\` ran, so whether it took effect is unknown; it is not done again: read the page before acting again`

/** How many times over what an act had a page ask its server for may have it ask for more, and
 *  still be waited for. */
export const ANSWER_ROUNDS = 3

const NO_PROBE = 'the page has no probe: it went on to another document'

/** A reply as the probe posts it, less its id and word. */
export interface ProbeReply {
  readonly ok?: unknown
  readonly err?: string
  readonly told?: readonly Notice[]
}

/** What one call came to, as a host's link tells it: the probe's reply; the document went away
 *  while it ran (`lost`: it may have done its work); no probe answered in this document (`gone`:
 *  nothing was done); or the host's own reason there is no answer. */
export type ProbeOutcome =
  | { readonly reply: ProbeReply }
  | { readonly lost: true }
  | { readonly gone: true }
  | { readonly error: string }

/** How a host makes one call, and its step before a second (none on the Mac). */
export interface ProbeTry {
  readonly once: () => Promise<ProbeOutcome>
  readonly again: () => Promise<void>
}

const missed = (outcome: ProbeOutcome): boolean => 'lost' in outcome || 'gone' in outcome

/** Call `name`'s value by `link`'s calls, `keep` handed what the page told; or the `Error` that
 *  says why there is none. */
export async function probeAnswer(
  name: string,
  link: ProbeTry,
  keep: (told: readonly Notice[]) => void,
): Promise<unknown> {
  const mutating = MUTATING.has(name)
  let outcome = await link.once()
  if ('lost' in outcome && mutating) throw new Error(unknownOutcome(name))
  if (missed(outcome)) {
    await link.again()
    outcome = await link.once()
  }
  if ('lost' in outcome && mutating) throw new Error(unknownOutcome(name))
  if (missed(outcome)) throw new Error(NO_PROBE)
  if ('error' in outcome) throw new Error(outcome.error)
  if (!('reply' in outcome)) throw new Error(NO_PROBE)
  const { reply } = outcome
  if (reply.told !== undefined && reply.told.length > 0) keep(reply.told)
  if (typeof reply.err === 'string') throw new Error(reply.err)
  return reply.ok ?? null
}

/** What each tab's pages told, kept until drained. */
export class Notices<K> {
  private readonly by = new Map<K, Notice[]>()

  keep(tab: K, told: readonly Notice[]): void {
    this.by.set(tab, [...(this.by.get(tab) ?? []), ...told])
  }

  /** What tab `tab` told since it was last asked. */
  drain(tab: K): readonly Notice[] {
    const told = this.by.get(tab) ?? []
    this.by.delete(tab)
    return told
  }

  /** Tab `tab` closed: nothing kept for it. */
  forget(tab: K): void {
    this.by.delete(tab)
  }
}
