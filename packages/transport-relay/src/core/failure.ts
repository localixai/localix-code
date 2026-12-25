/**
 * What a failure to reach a machine means for what comes next (TERM-118, E5.4), the one place that
 * says it. `transient` (the network), `busy` (the relay restarting, full or failing for a while, or
 * an answer that is not the relay's: a captive portal, a proxy) and `offline` (the machine is not
 * there) may be tried again after a wait; `broken` (a stream that served, then broke off in the
 * middle) and `storage` (the page's store failed for now) a few times; `authentication` needs a
 * fresh token first; `replaced` (another of the page's connections took this one's place) is not
 * taken back by itself; `trust` (removed, untrusted, a conflict of logs), `protocol` (a key that
 * does not match, a handshake that does not hold) and `unkept` (the page can keep no keys, or what
 * it kept does not verify) never retry by themselves. A close code and its reason are the relay's or
 * the machine's word in the clear: a hint, which may earn another handshake and never skips one.
 */
import type { EndKind } from '@localix-code/contracts'

/** Every end of `contracts`' `EndKind` but a close on this side's word. */
export type FailureKind = Exclude<EndKind, 'closed'>

/** Whether a failure of this kind may be tried again without a person. */
export const RETRIES: Readonly<Record<FailureKind, boolean>> = {
  transient: true,
  busy: true,
  broken: true,
  offline: true,
  storage: true,
  authentication: false,
  replaced: false,
  trust: false,
  protocol: false,
  unkept: false,
}

/** How a socket closed. */
export interface Closed {
  readonly code: number
  readonly reason: string
  /** The stream had passed its handshake and its checks, and carried the machine's messages. */
  readonly served: boolean
}

/** Closes that say only that this side was late: a page frozen in the middle of its handshake. The
 *  relay's `proof` is a wrong proof too, which a new attempt meets again, after a longer wait. */
const LATE: ReadonlySet<string> = new Set([
  '4403 proof',
  '1008 no handshake in time',
  '1008 no acp in time',
])

/** The codes with one meaning, whenever they come. */
const CODES: Readonly<Record<number, FailureKind>> = {
  1011: 'busy',
  1012: 'busy',
  1013: 'busy',
  1014: 'busy',
  4401: 'authentication',
  4403: 'trust',
  4404: 'offline',
  4409: 'replaced',
  4410: 'trust',
  4426: 'protocol',
  4429: 'busy',
}

/** The codes of a frame that does not hold: in a handshake a refusal, on a stream that served a
 *  break, since its keys were checked and only what came after them was lost. */
const FRAMES: ReadonlySet<number> = new Set([1003, 1007, 1008, 1009, 4400])

/** A close's kind (`docs/link.md`, "Closes", "Close codes"). A `1000` before the stream served is a
 *  machine that is not there; after it, a drop like another: the relay says it to both ends when
 *  either went, a phone's slow one included. */
export function closeKind({ code, reason, served }: Closed): FailureKind {
  if (LATE.has(`${String(code)} ${reason}`)) return 'transient'
  if (FRAMES.has(code)) return served ? 'broken' : 'protocol'
  if (code === 1000) return served ? 'transient' : 'offline'
  return CODES[code] ?? 'transient'
}

/** Where an HTTP status came from: a 404 is a machine not there for a ticket, a fault elsewhere. */
export type Endpoint = 'ticket' | 'log'

/** An HTTP answer that was not what was asked. */
export interface Refused {
  /** 0 is no answer at all. */
  readonly status: number
  /** The body held an error's code, as the relay's own refusals do (`{"error":"<code>"}`). */
  readonly named: boolean
}

/** The statuses that ask to come again, whoever says them. */
const AGAIN: ReadonlySet<number> = new Set([408, 425, 429])

/** What a refusal in the relay's own words means; every other is a fault of the request. */
const NAMED: Readonly<Record<Endpoint, Readonly<Record<number, FailureKind>>>> = {
  ticket: { 403: 'trust', 404: 'offline' },
  log: { 403: 'trust' },
}

/** An HTTP answer's kind. Only a refusal in the relay's own words is final: any other page, a `200`
 *  that is no ticket included, is a network's own standing in its place, and passes. */
export function statusKind({ status, named }: Refused, endpoint: Endpoint = 'log'): FailureKind {
  if (status === 0) return 'transient'
  if (status === 401) return 'authentication'
  if (!named || status < 400 || status >= 500 || AGAIN.has(status)) return 'busy'
  return NAMED[endpoint][status] ?? 'protocol'
}
