/**
 * A call with the agent of one session: from its beginning to its end all that is said goes to that agent, with no press.
 * The person alone begins and ends it. There is one at a time on a computer, whichever window it is in; on hold the
 * microphone is shut and the call stands. The composer of its session has the microphone (`hands-free.ts`).
 */
import type { SessionId } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { PageChannel } from '../lib/page-channel.ts'
import { pageChannel } from '../lib/page-channel.ts'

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
}

let call: Call | null = null
/** A new session is being opened, and the call goes on in it. */
let goesOn = false
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
/** The other windows, for as long as there is a call here: one that begins there ends it. */
let others: PageChannel | null = null

function put(next: Call | null): void {
  call = next
  if (next === null) {
    others?.close()
    others = null
  }
  for (const place of places) place()
}

export const callNow = (): Call | null => call

export function beginCall(session: SessionId): void {
  if (others === null) {
    others = pageChannel('lx-call')
    others.hear(endCall)
  }
  others.say('begun')
  const now = Date.now()
  put({ session, begun: now, since: now, spent: 0, held: false, small: true })
}

export const endCall = (): void => put(null)

export function holdCall(held: boolean): void {
  if (call === null || call.held === held) return
  put({ ...call, held, spent: talked(call, Date.now()), since: Date.now() })
}

export function shrinkCall(small: boolean): void {
  if (call !== null && call.small !== small) put({ ...call, small })
}

/** The next session that opens has the call, if there is one. */
export const callGoesOn = (): void => {
  goesOn = call !== null
}

/** That session's composer is there; `always`: whatever session stands in this window has its call. */
export function callComes(session: SessionId, always: boolean): void {
  if (call !== null && (goesOn || always) && call.session !== session) put({ ...call, session })
  if (call?.session === session) goesOn = false
}

/** That session's composer is gone, and the microphone with it. */
export function callLeaves(session: SessionId): void {
  if (call?.session === session && !goesOn) holdCall(true)
}

/** How long was talked, what it was on hold left out. */
export const talked = ({ held, since, spent }: Call, now: number): number =>
  held ? spent : spent + Math.max(0, now - since)

const useCall = (): Call | null => useSyncExternalStore(follow, () => call)

/** The call of that session; null, there is none. */
export function useCallOf(session: SessionId | null): Call | null {
  const now = useCall()
  return now?.session === session ? now : null
}
