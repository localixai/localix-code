/**
 * A message that is being spoken goes with the person to another window of the app, as a call does (`call.ts`): the voice
 * begins there first, and as that listens the one here ends, its last words worked out and put into the message. What is
 * written goes by its own way (`wing/draft-way.ts`), so the words stand there before those that come.
 */
import { useSyncExternalStore } from 'react'

import type { Way } from './call.ts'
import { callNow, hands, hearTaken } from './call.ts'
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
    if (recording === voice) recording = null
  }
}

/** Whether the person speaks here, on a call or to write a message down. */
export const isSpokenTo = (): boolean => callNow() !== null || recording !== null

/** Offers what they speak to to the window they are at now. */
export function handVoice(way: Way, chat: string | null): void {
  if (isSpokenTo()) hands(way, { call: callNow(), chat })
}

/** The session whose composer is to listen as soon as it is there. */
let due: string | null = null
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
function put(next: string | null): void {
  due = next
  for (const place of places) place()
}

/** The message goes on being spoken in that session. */
export function recordsOn(session: string): void {
  put(session)
  setTimeout(() => {
    if (due === session) put(null)
  }, COMES_MS)
}

/** It has begun. */
export const recordsOff = (): void => put(null)

export const useRecordsOn = (session: string): boolean =>
  useSyncExternalStore(follow, () => due === session)
