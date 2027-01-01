/**
 * Speaking with no hands, for as long as a call with the session's agent lasts (`call.ts`): the microphone is open whenever
 * the agent is not at work, a pause ends what was said and sends it, and a question that stands is answered the same way
 * (`voice-answer.ts`). At work, and while its answer is said aloud (`aloud.ts`), they are heard too, and the agent gives way (`stop-ear.ts`). Written in, the field has the word: the microphone
 * waits until that has gone. With no call nothing of it happens, and a voice is the message's alone.
 */
import type { DraftPart, Item, SessionId, TurnView } from '@localix-code/contracts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import { useHost } from '../host.tsx'
import type { Small } from '../slots.tsx'
import { useSlots } from '../slots.tsx'
import type { Call } from './call.ts'
import { useAnswersAloud } from './aloud.ts'
import {
  callComes,
  callGoesOn,
  callMoved,
  callSays,
  callLeaves,
  callLives,
  callNow,
  endCall,
  holdCall,
  useCallOf,
} from './call.ts'
import { useCarried } from './carried.ts'
import type { Dictate } from './dictation.ts'
import { useByHand } from './by-hand.ts'
import { useOverAsked } from './over-asked.ts'
import { usePause } from './pause.ts'
import type { SpokenCommand } from './spoken-words.ts'
import { commandIn, EXPECTED, isAmong, isHalt } from './spoken-words.ts'
import { useStopEar } from './stop-ear.ts'
import type { Heeds } from './use-dictation.ts'
import type { VoiceAsks } from './voice-answer.ts'

/** The composer the voice is of. */
interface Free extends Required<Heeds> {
  readonly session: SessionId
  /** A new chat, that is no session until its first message. */
  readonly fresh: boolean
  /** All that was said in it; `known`, once it has come. */
  readonly items: readonly Item[]
  readonly known: boolean
  readonly voice: Dictate
  /** Its agent is at work. */
  readonly busy: boolean
  /** The last turn of its agent, or the one it is at. */
  readonly turn: TurnView
  /** Its last turn was stopped by a person. */
  readonly halted: boolean
  /** What is written, and whether that is anything. */
  readonly draft: Draft
  readonly written: boolean
  /** The composer as it is drawn; null, it is not yet. */
  readonly place: Element | null
  /** Something stands in the field's place. */
  readonly covered: boolean
  /** Bumped at each message that goes. */
  readonly sent: number
  readonly send: () => void
  /** Puts words into the message, and, `adds`, on the same line with those that stand there. */
  readonly restore: (parts: readonly DraftPart[]) => void
  readonly adds: (text: string) => void
  /** What is written was said in another window, and they go on with it. */
  readonly isCarried?: boolean
}

/** A turn has ended after that message: whoever stopped it, there is no more to come. Where nobody knows when, that is so of
 *  one that stood there from the first. */
const isPast = ({ at }: { readonly at: number | null }, { since, stopReason }: TurnView) =>
  stopReason !== null && (since === null || at === null || since >= at)

/** Whether a message that went has no answer yet: the agent may not have begun, nor the page have heard of it. It may be
 *  stopped before it says anything, and its message then stays the last there is. */
function useAwaits({ sent, items, turn }: Free): boolean {
  const [asked, setAsked] = useState<{ sent: number; items: unknown; turn: TurnView }>({
    sent,
    items: null,
    turn,
  })
  const now = asked.sent === sent ? asked : { sent, items, turn }
  if (now !== asked) setAsked(now)
  const isNew = now.turn.since !== turn.since || now.turn.stopReason !== turn.stopReason
  if (isNew && turn.stopReason !== null) return false
  const last = items.at(-1)
  const isLast = last !== undefined && 'echo' in last
  return now.items === items || (isLast && (now.items !== null || !isPast(last, turn)))
}

/** A message goes once the words are in it. */
function useSends(send: () => void): () => void {
  const [count, setCount] = useState(0)
  const latest = useRef(send)
  latest.current = send
  useLayoutEffect(() => {
    if (count > 0) latest.current()
  }, [count])
  return () => setCount((value) => value + 1)
}

type Does = (command: SpokenCommand) => boolean

/** What a chat does of what is said to it; the small window over other apps does its own (`Small.told`), but the call's. */
function useOwnWords({ session, busy, covered }: Free): Does {
  const host = useHost()
  const { small } = useSlots()
  const calls: { readonly [C in SpokenCommand]?: () => void } = {
    rest: () => holdCall(true),
    end: endCall,
  }
  const own: { readonly [C in SpokenCommand]?: () => void } = {
    anew: () => {
      callGoesOn()
      host.navigate({ kind: 'home' })
    },
    fold: endCall,
    stop: () => {
      if (busy || covered) host.post({ type: 'cancel', session })
    },
  }
  return (command) => {
    const act = calls[command] ?? (small === undefined ? own[command] : undefined)
    act?.()
    return act !== undefined || small?.told(command) === true
  }
}

/** Who speaks ends the work; what they said goes as the next message once the agent has stopped, or, with the call held or
 *  over by then, stays in the message, unsent. True while they speak, and while that one waits. */
function useStops(
  { session, voice, covered, written, restore, adds, isCarried = false }: Free,
  { listens, busy, answer }: { listens: boolean; busy: boolean; answer: string | null },
  acts: { readonly hush: () => void; readonly stop: () => void; readonly does: Does },
  sends: () => void,
): boolean {
  const [next, setNext] = useState('')
  const rests = voice.phase === 'idle'
  const isSpeaking = useStopEar(
    session,
    { may: listens && !covered && rests, on: busy || answer !== null },
    { ...acts, answer: answer ?? '', next: setNext },
  )
  const isDue = next !== '' && (!busy || !listens)
  useEffect(() => {
    if (!isDue) return
    setNext('')
    if (isCarried) adds(next)
    else restore([{ kind: 'text', text: next }])
    // Something is written there already: the person puts the two together.
    if (listens && !written && !covered) sends()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isDue])
  return isSpeaking || next !== ''
}

/** What was written last in the chat, as it is said aloud. */
const answerOf = (items: readonly Item[]): string => {
  const last = items.at(-1)
  return last !== undefined && 'markdown' in last ? last.markdown : ''
}

/** The answers are heard, and the work and they give way to who speaks. While one is heard the message's microphone would take it
 *  for the person's: another one listens, as at work. */
function useAnswered(
  free: Free,
  {
    call,
    onCall,
    busy,
  }: { readonly call: Call | null; readonly onCall: boolean; readonly busy: boolean },
  does: Does,
  sends: () => void,
): { readonly stopped: boolean; readonly speaks: boolean } {
  const { voice, items, known, covered, written, halted } = free
  const talks = voice.phase !== 'idle' && !voice.waits()
  const taken = covered || written || talks
  const { speaks, hush } = useAnswersAloud({ call, items, known, busy, taken, halted })
  const stop = () => {
    hush()
    does('stop')
  }
  const answer = speaks ? answerOf(items) : null
  const acts = { hush, stop, does }
  return { stopped: useStops(free, { listens: onCall, busy, answer }, acts, sends), speaks }
}

/** What is said belongs to what stood as it was begun. As another question comes, words meant for the one before are
 *  dropped, and those of a message stay in it, unsent; a voice nobody has spoken to yet goes over to the next step. */
function useOneQuestion(voice: Dictate, asks: VoiceAsks | null): void {
  const [id, step] = [asks?.id, asks?.step]
  const stood = useRef({ id, step })
  useEffect(() => {
    const was = stood.current
    stood.current = { id, step }
    if (was.id === id && was.step === step) return
    if (voice.phase === 'idle' || voice.waits()) return
    if (was.id === undefined) voice.keep()
    else voice.cancel()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, step])
}

/** Said to a question it is no answer, but shuts the microphone or ends the call or the work. A word of the question's own is
 *  its answer, be it "stop". */
function endsIt(text: string, asks: VoiceAsks, does: Does): boolean {
  if (isAmong(text, asks.expects)) return false
  const command = commandIn(text)
  if (command === 'rest' || command === 'end') return does(command)
  return isHalt(text) && does('stop')
}

/** Whether it was for the window, which has done it, or may be the name of something to press there: that is looked for,
 *  and else sent as it was said. What was written, sent or asked meanwhile, and a call that is held or over by then, leave
 *  it in the message, unsent: it would go with what the person has not sent. */
function useForWindow(
  free: Free,
  small: Small | undefined,
  acts: { readonly does: Does; readonly sends: () => void },
): (text: string, command: SpokenCommand | null) => boolean {
  const latest = useRef(free)
  latest.current = free
  return (text, command) => {
    if ((command !== null && acts.does(command)) || small?.deed(text) === true) return true
    const pressed = free.busy ? null : (small?.presses(text) ?? null)
    const begun = callNow()?.begun
    void pressed?.then((is) => {
      if (is) return
      const { written, covered, sent, session, restore } = latest.current
      const call = callNow()
      const isOn = call?.begun === begun && call?.session === session && !call.held
      restore([{ kind: 'text', text }])
      if (isOn && !written && !covered && sent === free.sent) acts.sends()
    })
    return pressed !== null
  }
}

/** The call goes where its session's composer goes, and ends by itself once it was forgotten. */
function useCallHere(
  { session, items, fresh, sent }: Free,
  call: Call | null,
  busy: boolean,
): void {
  const isOver = useSlots().small !== undefined
  // A new chat's first message opens the session the call goes on in; left before that, it is one like any other.
  const isOpening = useRef(false)
  isOpening.current = fresh && sent > 0
  useEffect(() => {
    callComes(session, isOver)
    // Over other apps the window comes back with it at once (`spot-talk.ts`).
    if (isOver) return undefined
    return () => {
      if (isOpening.current && callNow()?.session === session) callGoesOn()
      callLeaves(session)
    }
  }, [session, isOver])
  const isOn = call !== null
  useEffect(() => {
    if (isOn) callLives(busy)
  }, [isOn, busy, items])
}

/** The question that stands, how a card puts it there, and whether a call is on, where it is answered aloud. */
export interface HandsFree {
  readonly asks: VoiceAsks | null
  readonly setAsks: (asks: VoiceAsks | null) => void
  readonly onCall: boolean
  /** What was said last answered nothing. */
  readonly missed: boolean
}

/** What is likely to be said now. An agent asks in plain words too, and a yes is the whole of the next message. */
const expectsOf = (
  asks: VoiceAsks | null,
  { covered, onCall }: Record<'covered' | 'onCall', boolean>,
): readonly string[] => (covered ? (asks?.expects ?? []) : onCall ? EXPECTED.yesOrNo : [])

/** The microphone shuts with the call. */
function useShuts(voice: Dictate, onCall: boolean): void {
  const now = useRef(voice)
  now.current = voice
  useEffect(() => {
    // Held, or over, in the middle of a sentence: the microphone shuts with it, and what was heard stays in the message.
    if (onCall || now.current.phase === 'idle' || !now.current.dictation.now().alone) return
    // Gone to another window, they go on there, and their words with them.
    if (callMoved()) now.current.cancel()
    else now.current.keep()
  }, [onCall])
}

/** What they said in the other window is no draft of theirs: they are in the middle of it. `isMoving`: something else is heard of them, or waits to go. */
function useOnTheWay(given: Free, call: Call | null, sends: () => void) {
  const isMoving = useRef(false)
  const isCarried = useCarried({ ...given, call, sends, isBusy: () => isMoving.current })
  return { isMoving, free: { ...given, isCarried, written: given.written && !isCarried } }
}

export function useHandsFree(given: Free): HandsFree {
  const { session, voice, said, fell, covered } = given
  const { small } = useSlots()
  const call = useCallOf(session)
  const onCall = call !== null && !call.held
  const [asks, setAsks] = useState<VoiceAsks | null>(null)
  const [missed, setMissed] = useState<string | null>(null)
  // The question that has its answer stands until the agent has it: what is said meanwhile is no other one.
  const [answered, setAnswered] = useState<string | null>(null)
  const stands = asks === null ? null : `${asks.id} ${asks.step ?? ''}`
  const sends = useSends(given.send)
  const { free, isMoving } = useOnTheWay(given, call, sends)
  const { written } = free
  const does = useOwnWords(free)
  usePause(voice, onCall && small?.held !== true)
  useByHand(voice, covered, free.place)
  useOneQuestion(voice, asks)
  const over = useOverAsked(voice, onCall)
  const isForWindow = useForWindow(free, small, { does, sends })
  const takes = (text: string): 'message' | 'taken' => {
    callSays('')
    if (text.trim() === '') return 'message'
    if (over.hears(text)) return 'taken'
    if (covered && asks !== null) {
      if (endsIt(text, asks, does)) return 'taken'
      const heard = asks.hears(text)
      setMissed(heard === 'none' ? asks.id : null)
      if (heard === 'answer') setAnswered(stands)
      return 'taken'
    }
    // Dictating into an existing draft is an edit, not a command or a new turn.
    if (!onCall || covered || written) return 'message'
    const command = commandIn(text)
    // Said once more to an agent that has stopped: it waits for what to do.
    if ((command === 'stop' && !free.busy) || isForWindow(text, command)) return 'taken'
    sends()
    return 'message'
  }
  useLayoutEffect(() => {
    said.current = takes
    // Its microphone is gone: what the person can mend is said, and the call waits for them.
    fell.current = (why) => {
      if (why !== 'too-long') holdCall(true)
      return onCall && why === 'too-long'
    }
    voice.expects.current = [...over.expects, ...expectsOf(asks, { covered, onCall })]
  })

  const awaits = useAwaits(free)
  const busy = free.busy || awaits
  useCallHere(free, call, busy)
  const { stopped, speaks } = useAnswered(free, { call, onCall, busy }, does, sends)
  isMoving.current = stopped
  // What the microphone is open for; another one is another voice.
  const talks = busy || written || speaks ? null : 'talk'
  const reason =
    onCall && !stopped ? (covered ? (stands === answered ? null : stands) : talks) : null
  const now = useRef(voice)
  now.current = voice
  const isShut = voice.phase === 'idle'
  useEffect(() => {
    // A reply can have reached its player earlier in this same commit, before the next render.
    if (reason === 'talk' && callNow()?.speech) return
    if (reason !== null && isShut) now.current.start(true)
  }, [reason, isShut])
  useEffect(
    // One that only waits ends with what it was for: a button was pressed, something is typed, the call is on hold.
    () => () => {
      if (now.current.waits()) now.current.cancel()
    },
    [reason, session],
  )
  useShuts(voice, onCall)
  return { asks, setAsks, onCall, missed: asks !== null && missed === asks.id }
}
