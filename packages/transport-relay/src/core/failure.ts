/**
 * What a failure to reach a machine means for what comes next (TERM-118, E5.4): `transient`
 * (the network, the relay busy or failing for a while) and `offline` (the machine is not there)
 * may be tried again after a wait; `authentication` needs a fresh token first; `replaced` (another
 * of the page's connections took this one's place) is not taken back by itself; `trust` (removed,
 * untrusted, a conflict of logs), `protocol` (a key that does not match, a frame that did not
 * open, an answer that is not one) and `storage` (the page's own store failed) never retry by
 * themselves. A close code is the relay's or the machine's word in the clear: a hint, read here
 * once. Every place that classifies a failure does it here.
 */
import type { EndKind } from '@localix-code/contracts'

/** Every end of `contracts`' `EndKind` but a close on this side's word. */
export type FailureKind = Exclude<EndKind, 'closed'>

/** Whether a failure of this kind may be tried again without a person. */
export const RETRIES: Readonly<Record<FailureKind, boolean>> = {
  transient: true,
  offline: true,
  authentication: false,
  replaced: false,
  trust: false,
  protocol: false,
  storage: false,
}

/** A close code's kind (`docs/link.md`, "Closes", "Close codes"). A `1000` on a stream is the
 *  machine closing it (signed out, stopping): offline until it is back. */
export function closeKind(code: number): FailureKind {
  if (code === 4401) return 'authentication'
  if (code === 4403 || code === 4410) return 'trust'
  if (code === 4404 || code === 1000) return 'offline'
  if (code === 4409) return 'replaced'
  if (code === 4400 || code === 4426 || code === 1003 || code === 1008) return 'protocol'
  return 'transient'
}

/** Where an HTTP status came from: a 404 is a machine not there for a ticket, a fault elsewhere. */
export type Endpoint = 'ticket' | 'log'

/** An HTTP status's kind. A status that is not an error (an answer of 200 that is not one) is a
 *  `protocol` failure; 0 is no answer at all. */
export function statusKind(status: number, endpoint: Endpoint = 'log'): FailureKind {
  if (status === 401) return 'authentication'
  if (status === 403) return 'trust'
  if (status === 404) return endpoint === 'ticket' ? 'offline' : 'protocol'
  if (status === 0 || status === 429 || status >= 500) return 'transient'
  return 'protocol'
}
