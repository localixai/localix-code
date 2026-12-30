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

/** A call as one window of the app offers it to the others. */
export interface Handed {
  readonly call: Call
  /** The chat it is to go on in; null, whichever stands there. */
  readonly chat: string | null
}
/** The person went from Localix Code to another app, or came back to it: the call is there for whoever takes it, and goes
 *  on where it is until somebody does. */
export type Way = 'away' | 'home'
/** `here`: it is in that window now; a person speaks to one agent at a time, so any other ends. */
type Said = Readonly<Partial<Record<Way, Handed>>> & { readonly here?: true }

let call: Call | null = null
/** A new session is being opened, and the call goes on in it. */
let goesOn = false
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}

/** The other windows, for as long as there is a call here or one is listened for. */
let others: PageChannel | null = null
const hearers = new Set<(said: Said) => void>()

function wire(): PageChannel {
  if (others !== null) return others
  others = pageChannel('localix-call')
  others.hear((data) => {
    const said = data as Said
    if (said.here) endCall()
    for (const hear of hearers) hear(said)
  })
  return others
}

function put(next: Call | null): void {
  call = next
  if (next === null && hearers.size === 0) {
    others?.close()
    others = null
  }
  for (const place of places) place()
}

export const callNow = (): Call | null => call

/** The call is in this window from now on. */
export function takeCall(next: Call): void {
  wire().say({ here: true } satisfies Said)
  put(next)
}

export function beginCall(session: SessionId): void {
  const now = Date.now()
  takeCall({ session, begun: now, since: now, spent: 0, held: false, small: true })
}

/** Offers the call to the window the person is at now. */
export function giveCall(way: Way, chat: string | null): void {
  if (call !== null) wire().say({ [way]: { call, chat } } satisfies Said)
}

/** Hears a call that is given so, until the returned call. */
export function hearCalls(way: Way, heard: (handed: Handed) => void): () => void {
  const hear = (said: Said): void => {
    const handed = said[way]
    if (handed !== undefined) heard(handed)
  }
  hearers.add(hear)
  wire()
  return () => {
    hearers.delete(hear)
    if (call === null) put(null)
  }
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
