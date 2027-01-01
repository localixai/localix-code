/** What the window over other apps is at (`spot-talk.ts` changes it, `spot-window.tsx` draws it). */
import type { SessionId } from '@localix-code/contracts'

import type { MenuAsk } from '../controls/menu.tsx'
import type { Fell } from '../voice/voice-ends.ts'
import type { DeedId } from './deeds.ts'
import type { Look, MenuCommand, SpotNow, SpotRefusal } from './spot-port.ts'
import type { Spot } from './spot.ts'

/** What was asked: a button, or the person's own words. */
export type Asked = DeedId | 'own'

/** A talk that was left: one of the stack in the corner of the screen, by the app it is in now. */
export interface Work {
  readonly session: SessionId
  /** The shell's hold on the window it is of, which the agent's hands act in. */
  readonly desk: number
  readonly app: Spot['app']
  /** The agent is done. */
  readonly ended: boolean
  /** The person was at the talk when it was, or has come to it since. */
  readonly seen: boolean
}

/** What of the stack stands while the window is folded: what needs the person or goes on. A talk that
 *  is over and read is behind the window's own button, in its app. */
export const atRest = (works: readonly Work[]): readonly Work[] =>
  works.filter(({ ended, seen }) => !ended || !seen)

/** A talk of the stack as it is left, `ended` or not: over, it was read. */
export const workOf = (session: SessionId, hold: Pick<Work, 'desk' | 'app'>, ended: boolean) => ({
  session,
  ...hold,
  ended,
  seen: ended,
})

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
  readonly stage: 'gone' | 'open' | 'refused'
  /** What it was opened by: the person, their pointer resting on the folded one, or an answer that came.
   *  Not opened by the person it has no keys. */
  readonly by: 'person' | 'pointer' | 'answer'
  /** Another opening is another turn. */
  readonly turn: number
  /** The turn it was drawn anew at last: one the person speaks in goes on over the next app as it is. */
  readonly drawn: number
  /** The shell's hold on the app under the window; null, it is under none. */
  readonly desk: number | null
  readonly look: Look | null
  /** The commands of the app's own menu; none until they are read. */
  readonly native: readonly MenuCommand[]
  /** A command of that menu is to be looked for: the window's own menu opens for it once (`spot-foot.tsx`). */
  readonly finds: MenuAsk | null
  readonly now: SpotNow | null
  readonly why: SpotRefusal | null
  /** What was asked last here; null, nothing yet. */
  readonly asked: Asked | null
  /** Asked, and the agent has not begun yet: it may have to be started first. */
  readonly starting: boolean
  /** The chat whose agent has done what was asked, by its own word, and is only still saying so. */
  readonly finished: SessionId | null
  /** A text is being put into the app, and the shell has the window out of sight meanwhile. */
  readonly putting: boolean
  readonly session: SessionId | null
  /** Said under the window's answer: a text copied and not put in, an idea that was kept. */
  readonly note: string | null
  /** Its text had no place: the person is to click where it goes, and comes back to it. */
  readonly seeks: boolean
  /** A voice is heard in the field. */
  readonly speaks: boolean
  /** The key that calls the window is held down, to speak for as long. */
  readonly held: boolean
  /** Why a voice ended by itself; null, none did just now. */
  readonly fell: Fell | null
  readonly kept: { readonly title: string; readonly file: string } | null
  /** The stack: the talks of the other apps, one for each. */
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
  desk: null,
  look: null,
  native: [],
  finds: null,
  now: null,
  why: null,
  asked: null,
  starting: false,
  finished: null,
  putting: false,
  session: null,
  note: null,
  seeks: false,
  speaks: false,
  held: false,
  fell: null,
  kept: null,
  works: [],
  news: false,
  away: false,
}
