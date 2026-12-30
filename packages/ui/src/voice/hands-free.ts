/**
 * Speaking with no hands, for who talks to their agents by voice (`Preferences.talksBy`), in every
 * composer alike: a pause ends what was said and sends it, and after each answer, whether what it answers
 * was spoken or typed, the microphone opens again by itself, until nobody says a word for a while. A
 * question that stands is answered the same way (`voice-answer.ts`). It listens once for each answer,
 * and only where the person is: one that came while they were elsewhere is listened after as they come
 * back. It is shut while the agent works, and what is done by hand comes first. Shut by the person it rests (`rests.ts`).
 */
import type { DraftPart, Item, SessionId } from '@localix-code/contracts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useHost } from '../host.tsx'
import { usePreferences } from '../lib/preferences.ts'
import type { Small } from '../slots.tsx'
import { useSlots } from '../slots.tsx'
import type { Dictate } from './dictation.ts'
import { useByHand } from './by-hand.ts'
import { useInFront } from './in-front.ts'
import { usePause } from './pause.ts'
import { putToRest, useRests } from './rests.ts'
import type { SpokenCommand } from './spoken-words.ts'
import { commandIn, EXPECTED, isAmong, isHalt } from './spoken-words.ts'
import { useStopEar } from './stop-ear.ts'
import type { Said } from './use-dictation.ts'
import type { VoiceAsks } from './voice-answer.ts'
import { useVoice } from './voice-context.tsx'
import { textOf } from './words.ts'

/** The sessions with something the person has not been listened to after: an answer, a question. */
const owed = new Set<SessionId>()

/** The next chat to open was asked for, to speak in. */
let isNextOwed = false

/** The person begins a new chat: it listens as it opens. */
export const listensNext = (): void => {
  isNextOwed = true
}

/** The composer the voice is of. */
interface Free {
  readonly session: SessionId
  /** All that was said in it. */
  readonly items: readonly Item[]
  readonly voice: Dictate
  readonly said: Said
  /** Its agent is at work. */
  readonly busy: boolean
  /** Something is written that was not sent. */
  readonly written: boolean
  /** Something stands in the field's place. */
  readonly covered: boolean
  /** Bumped at each message that goes. */
  readonly sent: number
  readonly send: () => void
  /** Puts words into the message. */
  readonly restore: (parts: readonly DraftPart[]) => void
  /** Where it is drawn; over other apps, in front as it is. */
  readonly place: Element | 'over' | null
}

/** What makes it listen now, by itself; null, nothing. Another one is another reason. */
function reasonOf({ busy, written, covered }: Free, asks: VoiceAsks | null): string | null {
  if (covered) return asks === null ? null : asks.id
  return busy || written ? null : 'talk'
}

/** Whether a message that went has no answer yet: the agent may not have begun, nor the page have heard of it. */
function useAwaits({ sent, items }: Free): boolean {
  const [asked, setAsked] = useState<{ sent: number; items: unknown }>({ sent, items: null })
  const now = asked.sent === sent ? asked : { sent, items }
  if (now !== asked) setAsked(now)
  const last = items.at(-1)
  return now.items === items || (last !== undefined && 'echo' in last)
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

const rested = (): true => {
  putToRest(true)
  return true
}

/** What a chat does of what is said to it; the small window over other apps does its own (`Small.told`). */
function useOwnWords({ session, busy, covered }: Free): (command: SpokenCommand) => boolean {
  const host = useHost()
  const { small } = useSlots()
  if (small !== undefined) return (command) => (command === 'rest' ? rested() : small.told(command))
  const own: { readonly [C in SpokenCommand]?: () => void } = {
    anew: () => {
      listensNext()
      host.navigate({ kind: 'home' })
    },
    // Heard and not sent: the microphone rests until the next answer.
    fold: () => undefined,
    rest: rested,
    stop: () => {
      if (busy || covered) host.post({ type: 'cancel', session })
    },
  }
  return (command) => {
    const act = own[command]
    act?.()
    return act !== undefined
  }
}

/** Notes each thing that is to be listened after, once. */
function useOwes(
  { session, sent }: Free,
  { busy, asks, byVoice }: { busy: boolean; asks: VoiceAsks | null; byVoice: boolean },
  small?: Small,
): void {
  const opens = useRef(small?.listens === true)
  useEffect(() => {
    if (opens.current || isNextOwed) owed.add(session)
    isNextOwed = false
  }, [session])
  // A question that is answered leaves the agent at work: what it ends with is listened after too.
  const id = asks?.id
  useEffect(() => {
    if (busy || sent > 0 || id !== undefined) owed.add(session)
  }, [session, busy, sent, id])
  // They have just chosen to talk: they are heard at once.
  const chose = useRef(byVoice)
  useEffect(() => {
    if (byVoice && !chose.current) {
      putToRest(false)
      owed.add(session)
    }
    chose.current = byVoice
  }, [session, byVoice])
}

/** "Stop" ends the work; what was said after it goes as the next message once the agent has stopped. True
 *  while that one waits. */
function useStops(
  { session, voice, covered, written, restore }: Free,
  { listens, busy }: { readonly listens: boolean; readonly busy: boolean },
  stop: () => void,
  sends: () => void,
): boolean {
  const [next, setNext] = useState('')
  const rests = voice.phase === 'idle'
  useStopEar(session, listens && busy && !covered && rests, (rest) => {
    stop()
    if (rest !== '') setNext(rest)
  })
  const isDue = next !== '' && !busy
  useEffect(() => {
    if (!isDue) return
    setNext('')
    restore([{ kind: 'text', text: next }])
    // Something is written there already: the person puts the two together.
    if (!written) sends()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isDue])
  return next !== ''
}

/** What is said belongs to what stood as it was begun. As another question comes, words meant for the one before are
 *  dropped, and those of a message stay in it, unsent; a voice nobody has spoken to yet goes over to the next step. */
function useOneQuestion(voice: Dictate, asks: VoiceAsks | null, relisten: () => void): void {
  const [id, step] = [asks?.id, asks?.step]
  const stood = useRef({ id, step })
  useEffect(() => {
    const was = stood.current
    stood.current = { id, step }
    if (was.id === id && was.step === step) return
    if (voice.phase === 'idle' || voice.waits()) return
    if (was.id === undefined) return voice.keep()
    voice.cancel()
    if (was.id === id) relisten()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, step])
}

type Does = (command: SpokenCommand) => boolean

/** Said to a question it is no answer, but shuts the microphone or ends the work. A word of the question's own is its
 *  answer, be it "stop". */
const endsIt = (text: string, asks: VoiceAsks, does: Does): boolean =>
  !isAmong(text, asks.expects) &&
  (commandIn(text) === 'rest' ? rested() : isHalt(text) && does('stop'))

/** Whether it was for the window, which has done it, or may be the name of something to press there: that is looked for,
 *  and else sent as it was said, with all that is attached. */
const forWindow =
  (
    { busy, restore }: Free,
    small: Small | undefined,
    acts: { readonly does: Does; readonly sends: () => void; readonly relisten: () => void },
  ) =>
  (text: string, command: SpokenCommand | null): boolean => {
    if ((command !== null && acts.does(command)) || small?.deed(text) === true) return true
    const pressed = busy ? null : (small?.presses(text) ?? null)
    void pressed?.then((is) => {
      if (is) return acts.relisten()
      restore([{ kind: 'text', text }])
      acts.sends()
    })
    return pressed !== null
  }

/** The question that stands, how a card puts it there, and whether the person talks by voice. */
export interface HandsFree {
  readonly asks: VoiceAsks | null
  readonly setAsks: (asks: VoiceAsks | null) => void
  readonly byVoice: boolean
  /** What was said last answered nothing. */
  readonly missed: boolean
}

export function useHandsFree(free: Free): HandsFree {
  const { session, voice, said, covered } = free
  const { small } = useSlots()
  const { talksBy } = usePreferences()
  const languages = useVoice()?.view.languages.length ?? 0
  const byVoice = talksBy === 'voice' && languages > 0
  const [asks, setAsks] = useState<VoiceAsks | null>(null)
  // What was said was no answer, or not all of it: it is listened for again.
  const [again, setAgain] = useState(0)
  const [missed, setMissed] = useState<string | null>(null)
  const sends = useSends(free.send)
  const does = useOwnWords(free)
  usePause(voice, byVoice && small?.held !== true)
  useByHand(voice, covered)

  const relisten = (): void => {
    owed.add(session)
    setAgain(again + 1)
  }
  const isForWindow = forWindow(free, small, { does, sends, relisten })
  useOneQuestion(voice, asks, () => byVoice && relisten())
  const answers = (text: string): 'taken' => {
    const heard = asks?.hears(text)
    setMissed(heard === 'none' ? (asks?.id ?? null) : null)
    if (heard !== 'answer' && byVoice) relisten()
    return 'taken'
  }
  const takes = (text: string): 'message' | 'taken' => {
    if (text.trim() === '') {
      // They spoke, and it came to nothing: they say it again.
      if (byVoice && textOf(voice.dictation.now().words) !== '') relisten()
      return 'message'
    }
    if (covered && asks !== null) return endsIt(text, asks, does) ? 'taken' : answers(text)
    if (!byVoice || covered) return 'message'
    const command = commandIn(text)
    // Said once more to an agent that has stopped: it waits for what to do.
    if (command === 'stop' && !free.busy) {
      relisten()
      return 'taken'
    }
    if (isForWindow(text, command)) return 'taken'
    sends()
    return 'message'
  }
  useLayoutEffect(() => {
    said.current = takes
    // An agent asks in plain words too, and a yes is the whole of the next message.
    const talks = byVoice ? EXPECTED.yesOrNo : []
    voice.expects.current = covered ? (asks?.expects ?? []) : talks
  })

  const awaits = useAwaits(free)
  const busy = free.busy || awaits
  useOwes(free, { busy, asks, byVoice }, small)
  const { place } = free
  const inFront = useInFront(
    place === 'over' ? null : place,
    small !== undefined || place === 'over',
    small?.aside === true,
  )
  const rests = useRests()
  const listens = byVoice && inFront && !rests
  const stopped = useStops(free, { listens, busy }, () => does('stop'), sends)
  const reason = listens && !stopped ? reasonOf({ ...free, busy }, asks) : null
  const now = useRef(voice)
  now.current = voice
  useEffect(() => {
    if (!inFront) return undefined
    // They went elsewhere before a word: it listens as they are back.
    return () => {
      if (!now.current.waits()) return
      now.current.cancel()
      owed.add(session)
    }
  }, [inFront, session])
  useEffect(() => {
    // What was begun by hand is heard already.
    if (reason !== null && owed.delete(session)) now.current.start(true)
    // One that only waits ends with what it was for: a button was pressed, something is typed.
    return () => {
      if (now.current.waits()) now.current.cancel()
    }
  }, [reason, again, busy, session])
  return { asks, setAsks, byVoice, missed: asks !== null && missed === asks.id }
}
