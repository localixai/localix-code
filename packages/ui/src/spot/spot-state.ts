/** What the window over other apps is at (`spot-talk.ts` changes it, `spot-window.tsx` draws it). */
import type { SessionId } from '@localix-code/contracts'

import type { Fell } from '../voice/voice-ends.ts'
import type { SpotApp, SpotNow } from './spot-port.ts'

/** A talk that was left: one of the stack in the corner of the screen, by the app it was asked in. */
export interface Work {
  readonly session: SessionId
  readonly app: SpotApp
  /** The agent is done. */
  readonly ended: boolean
  /** The person was at the talk when it was, or has come to it since. */
  readonly seen: boolean
}

/** What of the stack stands while the window is folded: what needs the person or goes on. A talk that
 *  is over and read is behind the window's own button. */
export const atRest = (works: readonly Work[]): readonly Work[] =>
  works.filter(({ ended, seen }) => !ended || !seen)

/** The stack but for that chat. */
export const without = (works: readonly Work[], session: string | null): readonly Work[] =>
  works.filter((work) => work.session !== session)

/** The stack once the agents that are not at work any more are done; null, nothing of it changed. */
export function overIn(
  works: readonly Work[],
  isBusy: (id: SessionId) => boolean,
): readonly Work[] | null {
  const isDone = ({ ended, session }: Work): boolean => !ended && !isBusy(session)
  return works.some(isDone)
    ? works.map((work) => (isDone(work) ? { ...work, ended: true } : work))
    : null
}

export interface SpotState {
  readonly stage: 'gone' | 'open'
  /** What it was opened by: the person, their pointer resting on the folded one, or an answer that came.
   *  Not opened by the person it has no keys. */
  readonly by: 'person' | 'pointer' | 'answer'
  /** Another opening is another turn. */
  readonly turn: number
  /** The turn it was drawn anew at last: one the person speaks in goes on over the next app as it is. */
  readonly drawn: number
  /** Which opening this is, by the shell's count; null, it is under none. */
  readonly opening: number | null
  /** The app it stands over. */
  readonly app: SpotApp | null
  readonly now: SpotNow | null
  /** Asked, and the agent has not begun yet: it may have to be started first. */
  readonly starting: boolean
  readonly session: SessionId | null
  /** A voice is heard in the field. */
  readonly speaks: boolean
  /** The key that calls the window is held down, to speak for as long. */
  readonly held: boolean
  /** Why a voice ended by itself; null, none did just now. */
  readonly fell: Fell | null
  /** The stack: the talks that were left. */
  readonly works: readonly Work[]
  /** A talk of the folded window has just ended, and stands as a line for a moment. */
  readonly news: boolean
  /** The person put the folded window away, until the next time they open it. */
  readonly away: boolean
}

export const NOTHING: SpotState = {
  stage: 'gone',
  by: 'person',
  turn: 0,
  drawn: 0,
  opening: null,
  app: null,
  now: null,
  starting: false,
  session: null,
  speaks: false,
  held: false,
  fell: null,
  works: [],
  news: false,
  away: false,
}
