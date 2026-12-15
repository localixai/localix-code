/**
 * What a chat's change says to the hand (the hand's touches, `feel.ts`), in measure: one cue
 * as a reply starts rather than one for each word, success when the turn ends, a warning when it
 * ends another way or the agent asks the person something, and nothing for the agent's steps (a
 * busy agent's tools would buzz in the hand of someone only reading), for what the chat held
 * before the phone looked, or for a turn the person stopped. Pure: a chat's counts before and now in, the cues and
 * the counts to keep out.
 */
import type { ItemKind, SessionView, TurnState } from '@localix-code/contracts'

import type { HandTouch } from './feel.ts'

/** A cue is one of the hand's touches (`feel.ts`). */
export type Cue = Extract<HandTouch, 'reply' | 'done' | 'stopped' | 'ask'>

/** What is kept of a chat between two looks. */
export interface Seen {
  readonly running: boolean
  /** The agent's replies (text items) in the chat. */
  readonly replies: number
  /** The agent's steps (tool items). */
  readonly steps: number
  readonly asks: number
  /** Why the last turn ended; null while one runs. */
  readonly stop: string | null
  /** The replies there were when the running turn started. */
  readonly base: number
}

/** Whether a turn is going on: waiting for the person's answer is still the turn. */
const GOING: { readonly [S in TurnState]: boolean } = { idle: false, running: true, waiting: true }

/** What each item counts as. */
const COUNTS: { readonly [K in ItemKind]: 'replies' | 'steps' | null } = {
  user: null,
  text: 'replies',
  thought: null,
  tool: 'steps',
  notice: null,
  compaction: null,
}

/** A chat's counts now, with no base yet (`cuesOf` keeps it). */
export function countsOf(session: SessionView): Seen {
  let replies = 0
  let steps = 0
  for (const item of session.items) {
    const counted = COUNTS[item.kind]
    if (counted === 'replies') replies += 1
    else if (counted === 'steps') steps += 1
  }
  return {
    running: GOING[session.turn.state],
    replies,
    steps,
    asks: session.asks.length,
    stop: session.turn.stopReason,
    base: replies,
  }
}

/** How a turn ended, said to the hand: a turn the person stopped says nothing. */
function ending(stop: string | null): Cue | null {
  if (stop === 'cancelled') return null
  return stop === 'end_turn' ? 'done' : 'stopped'
}

/** The cues between two looks at one chat, and what to keep for the next. */
export function cuesOf(
  before: Seen | undefined,
  now: Seen,
): { readonly cues: readonly Cue[]; readonly seen: Seen } {
  if (before === undefined) return { cues: [], seen: now }
  const started = now.running && !before.running
  const base = started ? before.replies : before.base
  const cues: Cue[] = []
  if (now.asks > before.asks) cues.push('ask')
  if (now.running && now.replies > before.replies && before.replies === base) cues.push('reply')
  if (before.running && !now.running) {
    const cue = ending(now.stop)
    if (cue !== null) cues.push(cue)
  }
  return { cues, seen: { ...now, base: now.running ? base : now.replies } }
}
