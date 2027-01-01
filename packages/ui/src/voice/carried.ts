/**
 * What somebody was in the middle of saying as they went to another window of the app (`Call.said`): it stands in the message there, and goes with what they
 * say next, or by itself once they say no more.
 */
import type { DraftPart } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import type { Call } from './call.ts'
import { callNow, callSays } from './call.ts'
import type { Dictate } from './dictation.ts'
import { useWaits } from './dictation.ts'
import { textOf } from './words.ts'

/** The window they left tells its last words by then. */
const SETTLES_MS = 150
/** They say no more: as long as a pause to think is. */
const SILENT_MS = 2500

interface At {
  readonly call: Call | null
  readonly voice: Dictate
  readonly draft: Draft
  /** Something else is heard of them, or waits to go. */
  readonly isBusy: () => boolean
  readonly restore: (parts: readonly DraftPart[]) => void
  readonly sends: () => void
}

/** Whether all that is written is what was said in the other window. */
export function useCarried({ call, voice, draft, isBusy, restore, sends }: At): boolean {
  const [carried, setCarried] = useState<string | null>(null)
  const isOn = call !== null && !call.held
  const begun = call?.begun
  const acts = useRef({ voice, restore, sends, isBusy })
  acts.current = { voice, restore, sends, isBusy }
  useEffect(() => {
    if (!isOn || (callNow()?.said ?? '') === '') return undefined
    const settles = setTimeout(() => {
      const said = callNow()?.said ?? ''
      callSays('')
      if (said === '') return
      setCarried(said)
      // The one that waits had its place in an empty message: it opens anew after these words.
      if (acts.current.voice.waits()) acts.current.voice.cancel()
      acts.current.restore([{ kind: 'text', text: said }])
    }, SETTLES_MS)
    return () => clearTimeout(settles)
  }, [isOn, begun])
  const { dictation } = voice
  useEffect(() => {
    if (!isOn) return undefined
    return dictation.subscribe(() => {
      const words = dictation.now().alone ? textOf(dictation.now().words) : ''
      if (words !== '') callSays(words)
    })
  }, [isOn, dictation])
  const isIt = carried !== null && draft.parts.length === 0 && draft.text.trim() === carried.trim()
  // Sent, or changed by hand, it is a message like any other.
  const stood = useRef(false)
  useEffect(() => {
    if (stood.current && !isIt) setCarried(null)
    stood.current = isIt
  }, [isIt])
  const waits = useWaits(voice)
  const isSilent = isIt && isOn && (voice.phase === 'idle' || waits)
  useEffect(() => {
    if (!isSilent) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      timer = setTimeout(() => (acts.current.isBusy() ? wait() : acts.current.sends()), SILENT_MS)
    }
    wait()
    return () => clearTimeout(timer)
  }, [isSilent])
  return isIt
}
