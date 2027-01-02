/**
 * What of the open chat outlives its opening: as it goes back into the shelf it is drawn as it was until that is over, and as it opens the card that was
 * pressed stays until the chat has come, so no other chat is seen in between.
 */
import type { ViewState } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import type { SpotState } from './spot-state.ts'

/** The shelf has taken a chat back by then (`MOTION.drawn`). */
const GOES_MS = 280
/** A chat is not waited for longer: the window says for itself that one is on its way. */
const COMES_MS = 400

/** The state the chat is drawn by: of one that has just been left, the last; null, there is none to draw. */
export function useLasting(state: SpotState): SpotState | null {
  const isOpen = state.stage === 'open'
  const [last, setLast] = useState<SpotState | null>(isOpen ? state : null)
  if (isOpen && last !== state) setLast(state)
  useEffect(() => {
    if (isOpen) return undefined
    const timer = setTimeout(() => setLast(null), GOES_MS)
    return () => clearTimeout(timer)
  }, [isOpen])
  return isOpen ? state : last
}

/** The chat it stands with is still to be fetched, or has none of its talk yet. */
const isComing = ({ session, now }: SpotState, { open }: ViewState): boolean => {
  if (session === null) return (now?.session ?? null) !== null
  const chat = open[session]
  return now?.session === session && (chat === undefined || chat.open === 'opening')
}

/** Whether the chat is to be waited for a moment more. */
export function useLate(state: SpotState, view: ViewState): boolean {
  const waits = state.stage === 'open' && isComing(state, view)
  const [over, setOver] = useState<number | null>(null)
  const { turn } = state
  useEffect(() => {
    if (!waits) return undefined
    const timer = setTimeout(() => setOver(turn), COMES_MS)
    return () => clearTimeout(timer)
  }, [waits, turn])
  return waits && over !== turn
}
