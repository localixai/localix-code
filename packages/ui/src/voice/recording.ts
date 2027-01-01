/**
 * A message that is being spoken goes with the person to another window of the app, as a call does (`call.ts`): the voice
 * begins there first, and as that listens the one here ends, its last words worked out and put into the message. What is
 * written goes by its own way (`small-window/draft-way.ts`), so the words stand there before those that come.
 */
import type { SessionId } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { Handed, Way } from './call.ts'
import { callNow, hands, hearTaken, takeCall, takesOver, withdraw } from './call.ts'
import type { Dictate } from './dictation.ts'

/** A composer that was not there by then is not to begin by itself. */
const COMES_MS = 3000

let recording: Pick<Dictate, 'finish'> | null = null

/** A message is spoken in this window, until the returned call. */
export function recordsHere(voice: Pick<Dictate, 'finish'>): () => void {
  recording = voice
  const stop = hearTaken(voice.finish)
  return () => {
    stop()
    if (recording !== voice) return
    recording = null
    if (callNow() === null) withdraw()
  }
}

/** Whether the person speaks here, on a call or to write a message down. */
export const isSpokenTo = (): boolean => callNow() !== null || recording !== null

/** Offers what they speak to to the window they are at now. */
export function handVoice(way: Way, chat: string | null): void {
  if (isSpokenTo()) hands(way, chat)
}

/** Both windows recheck the destination when the source replies, and again when a new microphone opens. */
export function takeVoice(
  handed: Handed,
  session: SessionId,
  here: () => boolean,
  small: boolean,
): void {
  const current = () => handed.current() && here()
  handed.ready((call, accept) => {
    if (!current()) return
    if (call === null) recordsOn(session, () => current() && accept(), current)
    else if (accept()) takeCall({ ...call, session, small: small || call.small })
  })
}

/** The session whose composer is to listen as soon as it is there. */
interface Due {
  readonly session: string
  readonly accept: () => boolean
  readonly current: () => boolean
}
let due: Due | null = null
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
function put(next: Due | null): void {
  due = next
  for (const place of places) place()
}

/** The message goes on being spoken in that session. */
export function recordsOn(
  session: string,
  accept = takesOver,
  current: () => boolean = () => true,
): void {
  const next = { session, accept, current }
  put(next)
  setTimeout(() => {
    if (due === next) put(null)
  }, COMES_MS)
}

/** It has begun. */
export const recordsOff = (): void => put(null)

export const useRecordsOn = (session: string): Due | null =>
  useSyncExternalStore(follow, () => (due?.session === session ? due : null))
