/**
 * Whether localixd has answered once in this page. Before that the view holds no fact about the
 * machine yet (its account reads as signed out only because nothing was said): what depends on
 * one waits for it, rather than showing a guess that the answer then replaces.
 */
import type { Phase } from '@localix-code/contracts'
import { useRef } from 'react'

export function useReached(phase: Phase): boolean {
  const reached = useRef(false)
  if (phase === 'ready') reached.current = true
  return reached.current
}
