/**
 * A call with the agent of one session: from its beginning to its end all that is said goes to that agent, with no press.
 * The person alone begins and ends it. There is one at a time on a computer, whichever window it is in; on hold the
 * microphone is shut and the call stands. The composer of its session has the microphone (`hands-free.ts`).
 */
import type { SessionId } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { PageChannel } from '../lib/page-channel.ts'
import { pageChannel } from '../lib/page-channel.ts'
import { uuid } from '../lib/prompt-key.ts'
import { settledOf } from './call-settled.ts'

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
  /** What that answer says, in short: an agent that tells its chat again calls what was said by other names (`aloud.ts`). */
  readonly lastSays?: string
}

/** An offer is not authority to start listening: the source supplies the current call only once the destination is ready. */
interface Offer {
  readonly id: string
  readonly chat: string | null
  readonly call: Call | null
}
interface Claim {
  readonly id: string
  readonly claim: string
}
export interface Handed {
  readonly chat: string | null
  readonly current: () => boolean
  /** Recheck the offer at the source. A dictation acknowledges only once its microphone is actually listening. */
  readonly ready: (receive: (current: Call | null, accept: () => boolean) => void) => void
  /** This window does not come before the person: what they speak to would go on out of their sight. */
  readonly cannot: () => void
}
export type Way = 'away' | 'home'
type Said = Readonly<Partial<Record<Way, Offer>>> & {
  readonly ready?: Claim
  readonly grant?: Claim
  readonly call?: Call | null
  readonly quiet?: string
  readonly withdrawn?: string
  readonly cannot?: string
  readonly settled?: string
  readonly here?: true
  readonly id?: string
  readonly claim?: string
}

let call: Call | null = null
/** Nothing was said, asked or answered for so long: the call was forgotten, and its microphone with it. */
const QUIET_MS = 10 * 60_000
let forgotten: ReturnType<typeof setTimeout> | undefined

/** Something was said, asked or answered; `works`, the agent is at work, which is waited for however long. */
export function callLives(works: boolean): void {
  clearTimeout(forgotten)
  forgotten = call === null || works ? undefined : setTimeout(endCall, QUIET_MS)
}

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

/** Until the other window acknowledges, the microphone and the live call stay here. */
let offered: {
  readonly offer: Offer
  readonly when: number
  claim?: string
  granted?: Call | null
} | null = null
let incoming: Offer | null = null
/** The acknowledgement and a withdrawal can cross on the way between windows. */
let accepting: { readonly id: string; readonly granted: Call | null } | null = null
const TRANSFER_MS = 3000

/** Focus came back or what was offered ended before the other window was ready. */
export function withdraw(): void {
  if (offered === null) return
  wire().say({ withdrawn: offered.offer.id } satisfies Said)
  offered = null
}

function grant(ready: Claim): void {
  if (offered === null || offered.offer.id !== ready.id) return
  if (Date.now() - offered.when > TRANSFER_MS) return unseen(ready.id)
  if (offered.claim !== undefined) return
  offered.claim = ready.claim
  offered.granted = offered.offer.call === null ? null : call
  wire().say({ grant: ready, call: offered.granted } satisfies Said)
}

/** The person has left this window, and the other does not come before them: nobody is heard by what they cannot see. */
function unseen(id: string): void {
  if (offered?.offer.id !== id || offered.claim !== undefined) return
  withdraw()
  holdCall(true)
}

/** A delayed acknowledgement of an earlier offer must not silence a new call. */
function isTaken(said: Said): boolean {
  if (said.id === undefined) {
    incoming = null
    accepting = null
    withdraw()
    return true
  }
  if (incoming?.id === said.id) incoming = null
  if (offered?.offer.id !== said.id || said.claim === undefined || offered.claim !== said.claim)
    return false
  const changed = offered.granted !== call && call !== null
  wire().say({ settled: said.id, ...(changed ? { call } : {}) } satisfies Said)
  offered = null
  return true
}

/** A withdrawal wins over an acknowledgement still in flight, never over a later call. */
function deliver(said: Said): void {
  if (said.quiet !== undefined) finishSpeech(said.quiet)
  if (said.ready !== undefined) return grant(said.ready)
  if (said.cannot !== undefined) return unseen(said.cannot)
  if (said.here && !isTaken(said)) return
  if (said.withdrawn !== undefined) return revoke(said.withdrawn)
  settle(said)
}

function revoke(id: string): void {
  if (incoming?.id === id) incoming = null
  if (accepting?.id === id) {
    accepting = null
    // The call goes on at its source, and so does an answer that is being said there.
    for (const hear of hearers) hear({ here: true, id })
  }
}

function settle(said: Said): void {
  if (accepting !== null && said.settled === accepting.id) {
    const { granted } = accepting
    accepting = null
    const latest = said.call
    if (call !== null && latest && granted && call.begun === latest.begun)
      put(settledOf(call, latest, granted))
    return
  }
  for (const hear of hearers) hear(said)
}

function wire(): PageChannel {
  if (others !== null) return others
  others = pageChannel('localix-call')
  others.hear((data) => deliver(data as Said))
  return others
}

/** Nobody is listened to any more. */
function rests(): void {
  if (hearers.size > 0) return
  incoming = null
  accepting = null
  withdraw()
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
export const hearTaken = (taken: (moving: boolean) => void): (() => void) =>
  hears((said) => {
    if (said.here) taken(said.id !== undefined)
  })

/** They are heard in this window from now on. */
export const takesOver = (): boolean => {
  incoming = null
  accepting = null
  withdraw()
  wire().say({ here: true } satisfies Said)
  rests()
  return true
}

/** The call that is here ends as another window hears them. */
let stops: (() => void) | null = null

/** An answer can finish in either window. An old player cannot reopen a newer call's microphone. */
export function quiet(id: string): void {
  const message = { quiet: id }
  wire().say(message)
  deliver(message)
  rests()
}

/** Keeps the sound's owner listening until the last sample, including after a handoff; `last`, the answer it is of. */
export function speaking(id: string, last: string, hush: () => void): () => void {
  const stop = hears((said) => {
    if (said.quiet === id) hush()
  })
  if (call !== null) put({ ...call, speech: id, last })
  return stop
}

/** That answer is not to be said any more; null, there is none yet. `says`: what it says in short, once it is whole. */
export function passOver(last: string | null, says = call?.lastSays ?? ''): void {
  if (call !== null && (call.last !== last || (call.lastSays ?? '') !== says))
    put({ ...call, last, lastSays: says })
}

function finishSpeech(id: string): void {
  if (call?.speech === id) put({ ...call, speech: null }, true)
}

function withSound(next: Call | null): Call | null {
  if (!next?.speech) return next
  const leaves = call !== null && call.session !== next.session
  return next.held || next.silent || leaves ? { ...next, speech: null } : next
}

/** Began, ended, held or gone on; its session, its card and its sound may be others all the same. */
const isTurned = (was: Call | null, now: Call | null): boolean =>
  was?.begun !== now?.begun || was?.held !== now?.held

/** While there is a call here, another window may take it. */
function mayLeave(isOn: boolean): void {
  if (isOn) stops ??= hearTaken((taken) => put(null, taken))
  else {
    goesOn = false
    accepting = null
    stops?.()
    stops = null
  }
}

function put(next: Call | null, keepPlayer = false): void {
  const was = call
  if (was?.session !== next?.session) withdraw()
  call = withSound(next)
  // Also where no composer is there to tell of it: a call that nobody sees does not last for ever.
  if (isTurned(was, next)) callLives(false)
  if (!keepPlayer && was?.speech && was.speech !== call?.speech) quiet(was.speech)
  mayLeave(next !== null)
  for (const place of places) place()
}

export const callNow = (): Call | null => call

/** The call is in this window from now on. */
export function takeCall(next: Call): void {
  put(next)
}

export function beginCall(session: SessionId): void {
  const now = Date.now()
  takesOver()
  takeCall({ session, begun: now, since: now, spent: 0, held: false, small: true })
}

/** Offers it to the window the person is at now. A second departure supersedes the first. */
export function hands(way: Way, chat: string | null): void {
  withdraw()
  const offer = { id: uuid(), chat, call }
  offered = { offer, when: Date.now() }
  wire().say({ [way]: offer } satisfies Said)
}

/** The latest offer alone may be claimed. Other windows that saw it lose it as soon as one takes it. */
export function hearHanded(way: Way, heard: (handed: Handed) => void): () => void {
  let waiting: { readonly claim: Claim; readonly receive: Parameters<Handed['ready']>[0] } | null =
    null
  const stop = hears((said) => {
    const offer = said[way]
    if (offer !== undefined) {
      incoming = offer
      waiting = null
      heard({
        chat: offer.chat,
        current: () => incoming === offer,
        ready: (receive) => {
          if (incoming !== offer || waiting !== null) return
          const claim = { id: offer.id, claim: uuid() }
          waiting = { claim, receive }
          wire().say({ ready: claim } satisfies Said)
        },
        cannot: () => {
          if (incoming !== offer) return
          incoming = null
          waiting = null
          wire().say({ cannot: offer.id } satisfies Said)
        },
      })
    }
    if (waiting === null || waiting.claim.claim !== said.grant?.claim || said.call === undefined)
      return
    const { claim, receive } = waiting
    const granted = said.call
    waiting = null
    if (incoming?.id !== claim.id) return
    receive(granted, () => {
      if (incoming?.id !== claim.id) return false
      incoming = null
      accepting = { id: claim.id, granted }
      wire().say({ here: true, ...claim } satisfies Said)
      return true
    })
  })
  return () => {
    incoming = null
    accepting = null
    withdraw()
    stop()
  }
}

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
  if (call !== null && (goesOn || always) && call.session !== session)
    put({ ...call, session, last: undefined })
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
