/** What a call is, and how long it has been talked (`call.ts`). Pure. */
import type { SessionId } from '@localix-code/contracts'

export interface Call {
  readonly session: SessionId
  readonly begun: number
  /** When it went on after a hold; none yet, when it began. */
  readonly since: number
  /** How long was talked before that. */
  readonly spent: number
  readonly held: boolean
  /** Over other apps it is its card alone, and not the session (`spot-open.tsx`). */
  readonly small: boolean
  /** Its answers are only read, not heard. */
  readonly silent?: boolean
  /** The window that began playing this answer keeps the audio. Only its identity travels. */
  readonly speech?: string | null
  /** The last answer that was said, or passed over, so none is said twice, nor one that was there before the call; not known until
   *  its session's composer is there. */
  readonly last?: string | null | undefined
  /** What the person is in the middle of saying: it goes with the call to another window, where they go on. */
  readonly said?: string
  /** What that answer says, in short: an agent that tells its chat again calls what was said by other names (`aloud.ts`). */
  readonly lastSays?: string
}

/** How long was talked, what it was on hold left out. */
export const talked = ({ held, since, spent }: Call, now: number): number =>
  held ? spent : spent + Math.max(0, now - since)
