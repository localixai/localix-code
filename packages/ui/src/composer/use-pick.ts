/**
 * The editor's own picker (a QuickPick), asked for by `pick`: a session's option (the host sets
 * it itself), every option at once, or a new chat's harness or folder, whose answer comes back as
 * `picked` with the same request number. Numbers run page-wide, so two askers never share one.
 */
import type { PickWhat, SessionId } from '@localix-code/contracts'
import { useCallback, useEffect, useRef } from 'react'

import { useHost } from '../host.tsx'
import { listenTo } from './signals.ts'

let lastRequest = 0

export interface PickRequest {
  readonly what: PickWhat
  readonly session: SessionId | null
  readonly option: string | null
  /** Called with what the person chose (null when they dismissed it); only harness and folder. */
  readonly answer?: (value: string | null) => void
}

export function usePick(): (request: PickRequest) => void {
  const host = useHost()
  const waiting = useRef(new Map<number, (value: string | null) => void>())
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
    ({ what, session, option, answer }: PickRequest) => {
      lastRequest += 1
      if (answer) waiting.current.set(lastRequest, answer)
      host.post({ type: 'pick', request: lastRequest, what, session, option })
    },
    [host],
  )
}
