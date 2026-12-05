/**
 * The composer's unsent text and chips for one session, kept by the host across a reload (the
 * page's saved state), and fed by the host's signals: parts to insert (the editor's selection,
 * picked context, files from disk) and a request for focus.
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import { EMPTY_DRAFT, useHost } from '../host.tsx'
import { insertParts } from './draft-parts.ts'
import { listenTo } from './signals.ts'
import { offerCaret } from '../lib/caret.ts'

export interface DraftState {
  readonly draft: Draft
  readonly update: (change: (draft: Draft) => Draft) => void
  readonly clear: () => void
}

export function useDraft(key: string, input: RefObject<HTMLTextAreaElement | null>): DraftState {
  const host = useHost()
  const [draft, setDraft] = useState<Draft>(() => host.readDraft(key))
  const latest = useRef(draft)
  const update = useCallback(
    (change: (draft: Draft) => Draft) => {
      const next = change(latest.current)
      if (next === latest.current) return
      latest.current = next
      setDraft(next)
      host.writeDraft(key, next)
    },
    [host, key],
  )
  const clear = useCallback(() => update(() => EMPTY_DRAFT), [update])
  useEffect(
    () =>
      listenTo(host, {
        insert: (signal) => {
          update((now) => insertParts(now, signal.parts))
          offerCaret(input.current)
        },
        focus: () => offerCaret(input.current),
      }),
    [host, update, input],
  )
  return { draft, update, clear }
}
