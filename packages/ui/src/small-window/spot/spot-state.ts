/** What the window over other apps is at (`spot-talk.ts` changes it, `spot-window.tsx` draws it). */
import type { SessionId } from '@localix-code/contracts'

import type { Fell } from '../../voice/voice-ends.ts'
import type { SpotNow, SpotPlace } from './spot-port.ts'
import type { Unread } from './spot-unread.ts'
import { ALL_READ } from './spot-unread.ts'

export interface SpotState extends Unread {
  readonly stage: 'gone' | 'open'
  /** What it was opened by: the person; their pointer, which only has a look and lets go of it as it leaves; or by itself, as it goes along
   *  with a call. Only the person's has the keys. */
  readonly by: 'person' | 'pointer' | 'itself'
  /** Where the shelf is; null, the shell has not said yet. */
  readonly place: SpotPlace | null
  /** Another opening is another turn. */
  readonly turn: number
  /** The turn it was drawn anew at last: one the person speaks in goes on over the next app as it is. */
  readonly drawn: number
  /** Which opening this is, by the shell's count; null, it is under none. */
  readonly opening: number | null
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
  /** The chat that is open in Localix Code, or that they went to here, the last one where a new one is: the folded window has it too. */
  readonly current: string | null
  /** The person put the folded window away, until the next time they open it. */
  readonly away: boolean
}

export const NOTHING: SpotState = {
  stage: 'gone',
  by: 'person',
  place: null,
  turn: 0,
  drawn: 0,
  opening: null,
  now: null,
  starting: false,
  session: null,
  speaks: false,
  held: false,
  fell: null,
  current: null,
  ...ALL_READ,
  away: false,
}
