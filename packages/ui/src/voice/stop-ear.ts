/**
 * While an agent works, who is on a call with it is heard for one thing: "stop". The microphone is one of its own, apart
 * from the message's: nothing it hears comes into the field, what is typed does not shut it, and
 * whatever else is said in the room is let go.
 */
import type { SessionId, VoiceEnd } from '@localix-code/contracts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { MessageField } from '../composer/field/message-field.ts'
import { endCall, holdCall } from './call.ts'
import { usePause } from './pause.ts'
import { commandIn, STOPS, stopIn } from './spoken-words.ts'
import type { Heeds } from './use-dictation.ts'
import { useDictation } from './use-dictation.ts'
import { STOP_PACE } from './utterance.ts'
import { useVoice } from './voice-context.tsx'

const NOTHING = () => undefined
const NO_NAMES = () => []

/** Ends there is nothing to say of: no word was to be kept, one that lasted its longest is followed by another, and a
 *  connection that is gone is told of by the page. What the person can mend is said as of any voice. */
const UNSAID: ReadonlySet<VoiceEnd> = new Set(['too-long', 'offline', 'broken'])

/** So often in a row an ear that fell is opened anew: one that falls each time hears nothing. */
const TRIES = 2

/** The sessions listened to now, for the places that say so. */
const heard = new Set<SessionId>()
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
function put(session: SessionId, on: boolean): void {
  if (on) heard.add(session)
  else heard.delete(session)
  for (const place of places) place()
}

/** Whether "stop" is heard there now: a microphone that is open is always told of. */
export const useHearsStop = (session: SessionId): boolean =>
  useSyncExternalStore(follow, () => heard.has(session))

/** `stop`: what was said after the word goes with it, the next message. */
export function useStopEar(session: SessionId, on: boolean, stop: (rest: string) => void): void {
  // Each time something was said, or nothing for long, or for the longest a voice may last, it listens anew.
  const [turn, setTurn] = useState(0)
  const again = () => setTurn((value) => value + 1)
  const said: Heeds['said'] = useRef(() => 'taken')
  said.current = (text) => {
    tries.current = 0
    const command = commandIn(text)
    // It begins as a stop does, and is of the call alone.
    if (command === 'rest') holdCall(true)
    else if (command === 'end') endCall()
    else {
      const asked = stopIn(text)
      if (asked !== null) stop(asked.rest)
    }
    again()
    return 'taken'
  }
  const tries = useRef(0)
  /** The connection went, and it listens again as the computer is there again. */
  const waits = useRef(false)
  const fell = useRef((why: VoiceEnd): boolean => {
    waits.current = why === 'offline'
    if (why === 'broken') tries.current += 1
    if (why === 'too-long' || (why === 'broken' && tries.current <= TRIES))
      setTurn((value) => value + 1)
    return UNSAID.has(why)
  })
  // The computer tells anew what it hears as a connection to it begins.
  const view = useVoice()?.view
  useEffect(() => {
    if (!waits.current) return
    waits.current = false
    setTurn((value) => value + 1)
  }, [view])
  const ear = useDictation(useRef<MessageField>(null), NOTHING, NO_NAMES, { said, fell })
  ear.expects.current = STOPS
  const now = useRef(ear)
  now.current = ear
  const renew = () => {
    now.current.cancel()
    again()
  }
  usePause({ ...ear, cancel: renew }, on, STOP_PACE)
  useEffect(() => {
    if (!on) return undefined
    now.current.start(true)
    return () => now.current.cancel()
  }, [on, turn])
  const open = on && ear.phase !== 'idle'
  useEffect(() => {
    if (!open) return undefined
    put(session, true)
    return () => put(session, false)
  }, [session, open])
}
