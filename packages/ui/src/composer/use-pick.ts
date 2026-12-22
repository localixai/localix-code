/**
 * The editor's own picker (a QuickPick), asked for by `pick`: a new chat's folder, whose answer
 * comes back as `picked` with the same request number. Numbers run page-wide, so two askers never
 * share one.
 */
import { useCallback, useEffect, useRef } from 'react'

import { useHost } from '../host.tsx'
import { listenTo } from './signals.ts'

let lastRequest = 0

/** Called with what the person chose; null when they dismissed it. */
type Answer = (value: string | null) => void

export function usePick(): (answer: Answer) => void {
  const host = useHost()
  const waiting = useRef(new Map<number, Answer>())
  useEffect(
    () =>
      listenTo(host, {
        picked: (signal) => {
          const answer = waiting.current.get(signal.request)
          waiting.current.delete(signal.request)
          answer?.(signal.value)
        },
      }),
    [host],
  )
  return useCallback(
    (answer: Answer) => {
      lastRequest += 1
      waiting.current.set(lastRequest, answer)
      host.post({ type: 'pick', request: lastRequest })
    },
    [host],
  )
}
