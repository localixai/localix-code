/**
 * What the core does after a connection to the daemon ends (TERM-118 E5.4): one mechanism, two
 * sets of numbers. A process of the host's own (`localixd acp`) is started again after 1, 2, 4, 8
 * and 16 seconds, then left for the person. A connection to a machine through the relay says why
 * it ended (`EndKind`): a drop or a machine away is tried again after a wait drawn at random up to
 * a bound that doubles from half a second to 30 (full jitter), never before what the relay asked
 * (`Retry-After`), and only once the network is there; a token that expired waits for a fresh one;
 * a removal, a broken check, a connection replaced or closed on this side's word is not tried
 * again by itself. The random draw is the host's, given with the end, so this stays a function.
 */
import type { EndKind, Phase, Problem } from '@localix-code/contracts'

/** Seconds before each restart of the host's own process; after the last it is left stopped. */
export const LOCAL_BACKOFF = [1, 2, 4, 8, 16] as const

/** The remote numbers, in ms: the first bound, the greatest, and how long a connection must
 *  have held for the next drop to start from the first bound again. */
export const REMOTE = { first: 500, most: 30_000, steady: 30_000 } as const

/** How a remote connection ended, as the host tells it. */
export interface Ended {
  readonly kind: EndKind
  /** Seconds the relay asked to wait (`Retry-After`), when it did. */
  readonly retryAfter: number | null
  /** The host's random draw in [0, 1), for the wait's jitter. */
  readonly chance: number
}

/** What comes next: a wait, an event to wait for, or nothing until the person asks. */
export type Plan =
  | { readonly kind: 'after'; readonly wait: number }
  | { readonly kind: 'on_network' }
  | { readonly kind: 'on_token' }
  | { readonly kind: 'stop'; readonly phase: Phase; readonly problem: Problem | null }

/** The wait before remote attempt `attempts` (from 0): drawn in [0, bound), at least Retry-After. */
export function remoteWait(attempts: number, ended: Ended): number {
  const bound = Math.min(REMOTE.most, REMOTE.first * 2 ** Math.min(attempts, 16))
  const floor = (ended.retryAfter ?? 0) * 1000
  return Math.max(floor, Math.floor(ended.chance * bound))
}

const failed = (title: string, detail: string, retry: boolean): Plan => ({
  kind: 'stop',
  phase: 'failed',
  problem: { title, detail, actions: retry ? ['retry'] : [] },
})

/** What an end is answered with, given how far the retries climbed and whether the network is up. */
interface Asked {
  /** The end came while the connection was asked to prove it is alive (`alive.ts`): a person is
   *  looking, so no wait is drawn; only what the relay asked for is kept. */
  readonly doubted?: boolean
  readonly attempts: number
  readonly ended: Ended
  readonly online: boolean
  readonly detail: string
}

const retried = ({ attempts, ended, online, doubted }: Asked): Plan => {
  if (!online) return { kind: 'on_network' }
  const wait = doubted ? (ended.retryAfter ?? 0) * 1000 : remoteWait(attempts, ended)
  return { kind: 'after', wait }
}

/** Each end's plan, and what the person is told of one not tried again by itself. */
const PLANS: { readonly [K in EndKind]: (asked: Asked) => Plan } = {
  transient: retried,
  offline: retried,
  authentication: () => ({ kind: 'on_token' }),
  trust: ({ detail }) =>
    failed(
      'This device can no longer reach the machine',
      `The account's devices changed. ${detail}`,
      false,
    ),
  protocol: ({ detail }) =>
    failed('The connection to the machine could not be checked', detail, true),
  replaced: () =>
    failed('The machine is open elsewhere', "Another connection took this one's place.", true),
  storage: ({ detail }) => failed('This browser could not keep its keys', detail, true),
  closed: () => ({ kind: 'stop', phase: 'stopped', problem: null }),
}

/** What follows a remote end, after `attempts` tries since the connection last held. */
export function remotePlan(asked: Asked): Plan {
  return PLANS[asked.ended.kind](asked)
}
