/**
 * A composer's voice from the press of its microphone to its words in the message: the page or the
 * computer records, what the computer hears is shown in the field as it comes, and the final words
 * go in at the caret as one change, which one undo takes back. Nothing said is lost: a voice that
 * ends by itself (the connection, the computer) leaves in the message what was heard until then.
 */
import type { VoiceEnd, VoiceSaid, VoiceSource } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { listenTo } from '../composer/signals.ts'
import type { DraftState, FieldRef } from '../composer/use-draft.ts'
import type { UiHost } from '../host.tsx'
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'
import { offerCaretIfFree } from '../lib/caret.ts'
import { isComposed } from '../lib/composing.ts'
import { feelTouch } from '../lib/feel.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import type { Dictate, Dictation } from './dictation.ts'
import { createDictation, isWaiting } from './dictation.ts'
import type { PageMicrophone } from './page-microphone.ts'
import { openMicrophone, refusalOf } from './page-microphone.ts'
import { useVoice } from './voice-context.tsx'
import { sayEnd } from './voice-ends.ts'
import { Voiced } from './voiced.ts'
import { likelyOf, spaced, textOf } from './words.ts'

interface Run {
  readonly id: string
  microphone: PageMicrophone | null
}

/** What becomes of a whole utterance: it is the message's, or it was taken for something else. */
type Said = RefObject<(text: string) => 'message' | 'taken'>

/** Who a voice is for: what it says goes there first, and, where it is no message, why it ended by itself. */
export interface Heeds {
  readonly said: Said
  /** True: the person is told nothing of it. */
  readonly fell?: RefObject<(why: VoiceEnd) => boolean>
}

/** What stands around one voice: where its words go, and how it comes to its end. */
interface Around {
  readonly host: UiHost
  readonly source: VoiceSource | null
  readonly dictation: Dictation
  readonly run: RefObject<Run | null>
  readonly field: FieldRef
  /** The voice is over: its words, if any, become the message's in the same frame they leave. */
  readonly settle: (text: string) => void
  /** It ended by itself: what was heard stays, and the person is told why. */
  readonly fall: (why: VoiceEnd) => void
  readonly takes: Said
}

function useAround(field: FieldRef, update: DraftState['update'], heeds: Heeds): Around {
  const host = useHost()
  const source = useVoice()?.source ?? null
  const { small } = useSlots()
  const says = useRef(sayEnd)
  says.current = small?.fell ?? sayEnd
  const [dictation] = useState(createDictation)
  const run = useRef<Run | null>(null)
  const { said: takes, fell } = heeds
  return useMemo(() => {
    const settle = (text: string): void => {
      run.current?.microphone?.close()
      run.current = null
      const at = field.current?.spokenAt() ?? null
      field.current?.speak(null)
      dictation.rest()
      if (text !== '')
        update((now) => {
          const place = at ?? now.text.length
          const [before, after] = [now.text.slice(0, place), now.text.slice(place)]
          const said = spaced(text, before, after)
          return { ...now, text: before + said + after, caret: before.length + said.length }
        })
      offerCaretIfFree(field.current?.node)
    }
    const fall = (why: VoiceEnd): void => {
      settle(textOf(dictation.now().words))
      if (fell?.current(why) === true) return
      says.current(why)
    }
    return { host, source, dictation, run, field, settle, fall, takes }
  }, [host, source, dictation, field, update, takes, fell])
}

/** The one voice heard in the window: a person speaks to one place at a time. */
let heard: Around | null = null

/** Whether this place may listen now: one that opens by itself never cuts who speaks elsewhere; one that was asked
 *  for does, and what was said there is kept. A place that only waits gives way to any other. */
function takesOver(around: Around, alone: boolean): boolean {
  const other = heard === around || heard?.run.current === null ? null : heard
  if (other !== null && alone && !isWaiting(other.dictation.now())) return false
  if (other !== null) keeping(other)
  heard = around
  return true
}

/** Begins a voice: the page's microphone first, where the page records, and then the computer. */
function begin(around: Around, phrases: readonly string[], alone: boolean): void {
  const { host, source, dictation, run, field, fall } = around
  if (source === null || !takesOver(around, alone)) return
  const mine: Run = { id: newPromptKey(), microphone: null }
  run.current = mine
  if (!alone) feelTouch('toggle')
  field.current?.speak(alone ? 'waits' : 'speaks')
  dictation.put({ phase: 'opening', alone })
  const listen = (): void => {
    host.post({ type: 'voice.start', id: mine.id, source, phrases })
    dictation.put({ phase: 'listening', since: Date.now() })
  }
  if (source === 'machine') return listen()
  const goes = (data: string): void => host.post({ type: 'voice.audio', id: mine.id, data })
  const voiced = new Voiced(goes)
  openMicrophone((data, level) => {
    if (run.current !== mine || dictation.now().phase !== 'listening') return
    if (alone) voiced.piece(data, level)
    else goes(data)
    dictation.loud(level)
  }).then(
    (microphone) => {
      // Cancelled while the browser was asking.
      if (run.current !== mine) return microphone.close()
      mine.microphone = microphone
      listen()
    },
    (error: unknown) => {
      if (run.current === mine) fall(refusalOf(error))
    },
  )
}

function finishing(around: Around): void {
  const { host, dictation, run } = around
  const mine = run.current
  const { phase } = dictation.now()
  // Nothing was said before the microphone opened, and it is not to open after its end.
  if (phase === 'opening') return cancelling(around)
  if (mine === null || phase !== 'listening') return
  feelTouch('toggle')
  mine.microphone?.close()
  mine.microphone = null
  host.post({ type: 'voice.finish', id: mine.id })
  dictation.put({ phase: 'finishing' })
}

function cancelling({ host, run, settle }: Around): void {
  if (run.current === null) return
  host.post({ type: 'voice.cancel', id: run.current.id })
  settle('')
}

function keeping(around: Around): void {
  const { host, dictation, run, settle } = around
  if (run.current === null) return
  host.post({ type: 'voice.cancel', id: run.current.id })
  settle(textOf(dictation.now().words))
}

/** What the computer says of this composer's voice, until the returned call. */
function hearing(around: Around): () => void {
  const { host, source, dictation, run, field, settle, fall, takes } = around
  const hears: {
    readonly [A in Exclude<VoiceSaid['at'], 'spoke' | 'spoken'>]: (
      said: Extract<VoiceSaid, { at: A }>,
    ) => void
  } = {
    heard: ({ settled, open, level, done }) => {
      dictation.hear(settled, open, done)
      if (!isWaiting(dictation.now())) field.current?.speak('speaks')
      if (source === 'machine') dictation.loud(level)
    },
    finished: ({ text }) => settle(takes.current(text) === 'taken' ? '' : text),
    ended: ({ why }) => fall(why),
  }
  return listenTo(host, {
    voice: ({ id, said }) => {
      if (run.current?.id !== id) return
      if (said.at === 'spoke' || said.at === 'spoken') return
      const hear = hears[said.at] as (said: VoiceSaid) => void
      hear(said)
    },
  })
}

/** `phrases`: names likely to be said here, read as a voice begins. */
export function useDictation(
  field: FieldRef,
  update: DraftState['update'],
  phrases: () => readonly string[],
  heeds: Heeds,
): Dictate {
  const around = useAround(field, update, heeds)
  const { dictation, run, source } = around
  const likely = useRef(phrases)
  likely.current = phrases
  const expects = useRef<readonly string[]>([])
  const [asks, setAsks] = useState(false)
  const knows = (useVoice()?.view.languages.length ?? 0) > 0
  const phase = useSyncExternalStore(dictation.subscribe, () => dictation.now().phase)
  useEffect(() => hearing(around), [around])
  // The composer goes (another chat, the window): its microphone goes with it.
  useEffect(() => () => cancelling(around), [around])
  return useMemo(() => {
    const finish = (): void => finishing(around)
    const cancel = (): void => cancelling(around)
    const asked = (): void => setAsks(false)
    return {
      dictation,
      phase,
      expects,
      start: (alone = false) => {
        if (run.current !== null || source === null) return
        if (knows) begin(around, likelyOf([...expects.current, ...likely.current()]), alone)
        else if (!alone) setAsks(true)
      },
      finish,
      cancel,
      keep: () => keeping(around),
      asks,
      asked,
      waits: () => isWaiting(dictation.now()),
      key: (event) => {
        // One that only waits leaves the keys to the field.
        if (run.current === null || isWaiting(dictation.now())) return false
        if (isComposed(event)) return false
        const act = { Escape: cancel, Enter: finish }[event.key]
        act?.()
        return act !== undefined
      },
    }
  }, [around, dictation, phase, run, source, knows, asks])
}
