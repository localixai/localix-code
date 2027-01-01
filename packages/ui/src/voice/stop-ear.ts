/**
 * While an agent works, or its answer is said aloud, who is on a call with it is heard all the same (`breaks-in.ts`): as they
 * speak it gives way, and what they said is the next message. The microphone is one of its own, apart from the
 * message's: what it hears stands where the field says what it takes, what is typed does not shut it, and what was not meant for the agent is let go.
 */
import type { SessionId, VoiceEnd } from '@localix-code/contracts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { MessageField } from '../composer/field/message-field.ts'
import { breaksSoFar, brokeIn } from './breaks-in.ts'
import { callMoved, callSays } from './call.ts'
import { usePause } from './pause.ts'
import type { SpokenCommand } from './spoken-words.ts'
import { commandIn, STOPS } from './spoken-words.ts'
import type { Heeds } from './use-dictation.ts'
import { useDictation } from './use-dictation.ts'
import { STOP_PACE } from './utterance.ts'
import { useVoice } from './voice-context.tsx'
import { textOf } from './words.ts'

const NOTHING = () => undefined
const NO_NAMES = () => []
const NOT_YET = { how: 'nothing', words: '' } as const

/** Ends there is nothing to say of: no word was to be kept, one that lasted its longest is followed by another, and a
 *  connection that is gone is told of by the page. What the person can mend is said as of any voice. */
const UNSAID: ReadonlySet<VoiceEnd> = new Set(['too-long', 'offline', 'broken'])

/** So often in a row an ear that fell is opened anew: one that falls each time hears nothing. */
const TRIES = 2

/** What is heard now of each session that is listened to, for the places that say so; empty, nothing yet. */
const heard = new Map<SessionId, string>()
const places = new Set<() => void>()
const follow = (place: () => void) => {
  places.add(place)
  return () => places.delete(place)
}
function put(session: SessionId, words: string | null): void {
  if (words === null) heard.delete(session)
  else heard.set(session, words)
  for (const place of places) place()
}

/** What is heard there while its agent works or speaks; null, nobody listens: a microphone that is open is always told of. */
export const useHeardNow = (session: SessionId): string | null =>
  useSyncExternalStore(follow, () => heard.get(session) ?? null)

/** What is done as they speak. */
interface Gives {
  /** The answer that is being said aloud; empty, none is. */
  readonly answer: string
  /** It is heard no more. */
  readonly hush: () => void
  /** The work ends, and the answer. */
  readonly stop: () => void
  /** What they said, once they have said it. */
  readonly next: (text: string) => void
  /** A word for the window itself; false, it has nothing to do by it. */
  readonly does: (command: SpokenCommand) => boolean
}

/** How the agent gives way to one voice: by the words so far, and by all of them. */
function useGivingWay(session: SessionId, gives: Gives) {
  const [speaks, setSpeaks] = useState(false)
  const latest = useRef(gives)
  latest.current = gives
  /** How far it has given way to this voice, and the words so far. */
  const gave = useRef<{ how: ReturnType<typeof breaksSoFar>; words: string }>(NOT_YET)
  const over = () => {
    gave.current = NOT_YET
    setSpeaks(false)
  }
  const ways = {
    hears: (words: string) => {
      if (words === '' || words === gave.current.words) return
      const { answer, hush, stop } = latest.current
      const was = gave.current.how
      const how = was === 'end' ? was : breaksSoFar(words, answer)
      gave.current = { how: how === 'nothing' ? was : how, words }
      put(session, words)
      if (gave.current.how !== 'nothing') callSays(words)
      if (how === 'nothing' || how === was) return
      setSpeaks(true)
      if (how === 'end') stop()
      else hush()
    },
    said: (text: string) => {
      const { answer, does, stop, next } = latest.current
      const command = commandIn(text)
      const came = brokeIn(text, answer)
      const isStopped = gave.current.how === 'end'
      over()
      callSays('')
      if (came === null) return
      // It is the window's, or the call's alone.
      if (command !== null && command !== 'stop' && does(command)) return
      if (!isStopped) stop()
      if (came.next !== '') next(came.next)
    },
    /** It breaks off in the middle: what they had said by then is not lost. */
    breaks: () => {
      // It goes with the call to the window they are at now.
      const { how, words } = gave.current
      over()
      if (how === 'nothing' || callMoved()) return
      callSays('')
      if (how === 'end') latest.current.next(words)
    },
  }
  const acts = useRef(ways)
  acts.current = ways
  return { speaks, acts }
}

/** `may`: it can be listened to here at all; `on`: the agent works or speaks. True while somebody is in the middle of what
 *  they say, though the agent has given way by then. */
export function useStopEar(
  session: SessionId,
  { may, on: isAtWork }: { readonly may: boolean; readonly on: boolean },
  gives: Gives,
): boolean {
  const { speaks, acts } = useGivingWay(session, gives)
  const on = may && (isAtWork || speaks)
  // Each time something was said, or nothing for long, or for the longest a voice may last, it listens anew.
  const [turn, setTurn] = useState(0)
  const again = () => setTurn((value) => value + 1)
  const said: Heeds['said'] = useRef(() => 'taken')
  said.current = (text) => {
    tries.current = 0
    acts.current.said(text)
    again()
    return 'taken'
  }
  const tries = useRef(0)
  /** The connection went, and it listens again as the computer is there again. */
  const waits = useRef(false)
  const fell = useRef((why: VoiceEnd): boolean => {
    acts.current.breaks()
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
  const { dictation } = ear
  useEffect(
    () => dictation.subscribe(() => acts.current.hears(textOf(dictation.now().words))),
    [dictation, acts],
  )
  // The call is held, or over, in the middle of it.
  useEffect(() => {
    if (!may) acts.current.breaks()
  }, [may, acts])
  const open = on && ear.phase !== 'idle'
  useEffect(() => {
    if (!open) return undefined
    put(session, '')
    return () => put(session, null)
  }, [session, open, turn])
  return speaks && may
}
