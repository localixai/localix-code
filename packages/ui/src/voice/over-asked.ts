/**
 * A question of another chat that stands over the one on a call (`small-window/spot/spot-others.tsx`): it has the word first, for its answers
 * alone. What was begun before it came was said to the chat under it, and so is all that is none of its answers.
 */
import { useEffect, useRef } from 'react'

import { useSlots } from '../slots.tsx'
import type { Dictate } from './dictation.ts'
import { answerIn, isAlways, isAmong } from './spoken-words.ts'

/** How that question is heard by the call under it. */
interface OverAsked {
  readonly expects: readonly string[]
  /** Whether what was said has answered it. */
  readonly hears: (text: string) => boolean
}

const NONE: OverAsked = { expects: [], hears: () => false }

export function useOverAsked(voice: Dictate, onCall: boolean): OverAsked {
  const over = useSlots().small?.over ?? null
  const stands = over === null ? null : `${over.id} ${over.step ?? ''}`
  /** The one that stood as the voice that is heard was begun. */
  const begun = useRef(stands)
  useEffect(() => {
    if (voice.phase === 'idle' || voice.waits()) begun.current = stands
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [stands, voice.phase])
  if (over === null || !onCall) return NONE
  const hears = (text: string): boolean => {
    if (begun.current !== stands) return false
    // Words of the person's own are an answer of some questions, and here they are meant for the call.
    const isOne = answerIn(text) !== null || isAlways(text) || isAmong(text, over.expects)
    return isOne && over.hears(text) !== 'none'
  }
  return { expects: over.expects, hears }
}
