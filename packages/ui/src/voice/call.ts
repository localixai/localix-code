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
  /** Its answers are only read, not heard. */
  readonly silent?: boolean
}

/** What the person speaks to, as one window of the app offers it to the others. */
export interface Handed {
  /** Null, it is no call: a message is being spoken (`recording.ts`). */
  readonly call: Call | null
  /** The chat it is to go on in; null, whichever stands there. */
  readonly chat: string | null
}
/** The person went from Localix Code to another app, or came back to it: what they speak to is there for whoever takes it,
 *  and goes on where it is until somebody does. */
export type Way = 'away' | 'home'
/** `here`: they are heard in that window now. A person speaks to one place at a time, so any other ends. */
type Said = Readonly<Partial<Record<Way, Handed>>> & { readonly here?: true }

let call: Call | null = null
/** A new session is being opened, and the call goes on in it. */
let goesOn = false
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}

/** The other windows, for as long as there is a call here or they are listened to. */
let others: PageChannel | null = null
const hearers = new Set<(said: Said) => void>()

function wire(): PageChannel {
  if (others !== null) return others
  others = pageChannel('localix-call')
  others.hear((data) => {
    const said = data as Said
    for (const hear of hearers) hear(said)
  })
  return others
}

/** Nobody is listened to any more. */
function rests(): void {
  if (hearers.size > 0) return
  others?.close()
  others = null
}

function hears(hear: (said: Said) => void): () => void {
  hearers.add(hear)
  wire()
  return () => {
    hearers.delete(hear)
    rests()
  }
}

/** Another window hears them now, until the returned call. */
export const hearTaken = (taken: () => void): (() => void) =>
  hears((said) => {
    if (said.here) taken()
  })

/** They are heard in this window from now on. */
export const takesOver = (): void => {
  wire().say({ here: true } satisfies Said)
  rests()
}

/** The call that is here ends as another window hears them. */
let stops: (() => void) | null = null

function put(next: Call | null): void {
  call = next
  if (next !== null) stops ??= hearTaken(() => put(null))
  else {
    stops?.()
    stops = null
  }
  for (const place of places) place()
}

export const callNow = (): Call | null => call

/** The call is in this window from now on. */
export function takeCall(next: Call): void {
  takesOver()
  put(next)
}

export function beginCall(session: SessionId): void {
  const now = Date.now()
  takeCall({ session, begun: now, since: now, spent: 0, held: false, small: true })
}

/** Offers it to the window the person is at now. */
export function hands(way: Way, handed: Handed): void {
  wire().say({ [way]: handed } satisfies Said)
  rests()
}

/** Hears what is handed that way, until the returned call. */
export const hearHanded = (way: Way, heard: (handed: Handed) => void): (() => void) =>
  hears((said) => {
    const handed = said[way]
    if (handed !== undefined) heard(handed)
  })

/** Whether what the agent answers is heard. */
export const silenceCall = (silent: boolean): void => {
  if (call !== null) put({ ...call, silent })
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
