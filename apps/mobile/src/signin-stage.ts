/**
 * Where one agent's sign-in stands, read the same way for every agent and wherever it opens from
 * (a chat's offer, the agents panel, a server's sheet), from what the agent says through localixd
 * (ACP's sign-in): `start` until the person picks a way, `asking` while the agent asks them
 * something (a link to open, a key), `waiting` while they finish in the browser or in its sign-in
 * program on this phone, `done` once it says it is signed in, or `failed` with why.
 */
import type { Ask, SignInState } from '@localix-code/contracts'

export type Stage =
  | { readonly at: 'start' }
  | { readonly at: 'asking'; readonly ask: Ask }
  | { readonly at: 'waiting' }
  | { readonly at: 'done' }
  | { readonly at: 'failed'; readonly why: string }

const START: Stage = { at: 'start' }
const WAITING: Stage = { at: 'waiting' }
const DONE: Stage = { at: 'done' }

/** What the agent's sign-in on this phone's server has said, and whether it ended well. */
interface Run {
  readonly lines: readonly string[]
  readonly ended: boolean | null
}

const ENDED_WELL: { readonly [K in 'true' | 'false']: (run: Run) => Stage } = {
  true: () => DONE,
  false: (run) => ({
    at: 'failed',
    why:
      run.lines.findLast((line) => line.trim() !== '')?.trim() ??
      'The sign-in ended before it finished.',
  }),
}

const SIGNED: { readonly [S in SignInState]: boolean } = {
  authenticated: true,
  unauthenticated: false,
  not_required: true,
  unknown: false,
}

/** What is known of one agent's sign-in now. */
export interface Facts {
  /** The person picked a way in this sheet. */
  readonly started: boolean
  readonly signed: SignInState
  /** Why its last sign-in through localixd failed; null when it did not. */
  readonly failed: string | null
  /** What it asks the person now (`AgentsView.asking`). */
  readonly asking: Ask | null
  /** The way taken is its sign-in program on this phone (a terminal way). */
  readonly ran: boolean
  /** What that program's run has said; undefined until it says anything. */
  readonly run: Run | undefined
}

export function stageOf(facts: Facts): Stage {
  const { started, signed, failed, asking, ran, run } = facts
  if (asking) return { at: 'asking', ask: asking }
  if (SIGNED[signed]) return DONE
  if (!started) return START
  // A program taken: its own run says how it goes; a failure through localixd is an earlier try's.
  if (ran) {
    if (!run || run.ended === null) return WAITING
    return ENDED_WELL[run.ended ? 'true' : 'false'](run)
  }
  if (failed !== null) return { at: 'failed', why: failed }
  return WAITING
}
