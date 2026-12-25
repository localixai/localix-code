/**
 * What the core does after a connection to the daemon ends (TERM-118 E5.4): one mechanism, two
 * sets of numbers. A process of the host's own (`localixd acp`) is started again after 1, 2, 4, 8
 * and 16 seconds, then left for the person. A connection to a machine through the relay says why
 * it ended (`EndKind`). A drop is made again at once when the page just came back, since a person
 * is looking; any other after a wait drawn at random up to a bound that doubles from half a second
 * to 30 (full jitter), so the pages a relay lost do not come back in one moment. A relay that is
 * busy or restarting always has that wait, never less than it asked (`Retry-After`). A stream that
 * broke off, or the page's store failing, is tried at once and then a few times more; with none
 * that held between them the person is told. A token that expired waits for a fresh one; a removal,
 * a broken check, a connection replaced or closed on this side's word is not tried again by itself.
 * The random draw is the host's, given with the end, so this stays a function.
 */
import type { EndKind, Phase, Problem } from '@localix-code/contracts'

/** Seconds before each restart of the host's own process; after the last it is left stopped. */
export const LOCAL_BACKOFF = [1, 2, 4, 8, 16] as const

/** The remote numbers, in ms: the first bound, the greatest while the page is shown and while it is
 *  hidden, and how long a connection must have held for the next drop to start over. */
export const REMOTE = { first: 500, most: 30_000, hidden: 300_000, steady: 30_000 } as const

/** Breaks in a row, none of them after a stream that held, that a person is told of. */
export const BREAKS_TOLD = 6

/** How long a break counts among the frequent, and how many of them end the `at once`. */
export const BREAKS_LATELY = { within: 600_000, most: 6 } as const

/** How a remote connection ended, as the host tells it. */
export interface Ended {
  readonly kind: EndKind
  /** Seconds the relay asked to wait (`Retry-After`), when it did. */
  readonly retryAfter: number | null
  /** The host's random draw in [0, 1), for the wait's jitter. */
  readonly chance: number
}

/** What comes next: a wait, a token to wait for, or nothing until the person asks. */
export type Plan =
  | { readonly kind: 'after'; readonly wait: number }
  | { readonly kind: 'on_token' }
  | { readonly kind: 'stop'; readonly phase: Phase; readonly problem: Problem | null }

/** A wait drawn in [0, bound), the bound doubling with `climbed` (from 0) up to `most`. */
export function drawn(climbed: number, chance: number, most: number = REMOTE.most): number {
  return Math.floor(chance * Math.min(most, REMOTE.first * 2 ** Math.min(climbed, 16)))
}

/** What an end is answered with. */
export interface Asked {
  readonly ended: Ended
  readonly detail: string
  /** Tries since the connection last held. */
  readonly attempts: number
  /** The page just came back, or the connection was being asked whether it is alive. */
  readonly returned: boolean
  /** Breaks in a row, this one counted, and the frequent ones. */
  readonly breaks: number
  readonly lately: number
  /** The greatest wait now. */
  readonly most: number
}

const failed = (title: string, detail: string, retry: boolean): Plan => ({
  kind: 'stop',
  phase: 'failed',
  problem: { title, detail, actions: retry ? ['retry'] : [] },
})

const UNCHECKED = 'The connection to the machine could not be checked'
const UNKEPT = 'This browser could not keep its keys'

const later = ({ attempts, ended, most }: Asked): Plan => ({
  kind: 'after',
  wait: drawn(attempts, ended.chance, most),
})

const dropped = (asked: Asked): Plan =>
  asked.returned && asked.attempts === 0 ? { kind: 'after', wait: 0 } : later(asked)

/** Tried at once, then a few times more, then told as `title`. */
const few =
  (title: string) =>
  ({ breaks, lately, ended, detail, most }: Asked): Plan => {
    if (breaks >= BREAKS_TOLD) return failed(title, detail, true)
    if (lately >= BREAKS_LATELY.most)
      return { kind: 'after', wait: drawn(lately, ended.chance, most) }
    return { kind: 'after', wait: breaks <= 1 ? 0 : drawn(breaks - 2, ended.chance, most) }
  }

/** Each end's plan, and what the person is told of one not tried again by itself. */
const PLANS: { readonly [K in EndKind]: (asked: Asked) => Plan } = {
  transient: dropped,
  busy: later,
  offline: later,
  broken: few(UNCHECKED),
  storage: few(UNKEPT),
  authentication: () => ({ kind: 'on_token' }),
  trust: ({ detail }) =>
    failed(
      'This device can no longer reach the machine',
      `The account's devices changed. ${detail}`,
      false,
    ),
  protocol: ({ detail }) => failed(UNCHECKED, detail, true),
  replaced: () =>
    failed('The machine is open elsewhere', "Another connection took this one's place.", true),
  unkept: ({ detail }) => failed(UNKEPT, detail, true),
  closed: () => ({ kind: 'stop', phase: 'stopped', problem: null }),
}

/** What follows a remote end. */
export function remotePlan(asked: Asked): Plan {
  return PLANS[asked.ended.kind](asked)
}
