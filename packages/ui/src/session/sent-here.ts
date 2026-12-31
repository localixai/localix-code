/**
 * The message this page has just sent, told as the chat shows it: the chat goes to its end for it (`use-follow.ts`), wherever the
 * person was reading, for they would see neither it nor its answer. One that waited in the queue goes when its turn comes, and one
 * from another device whenever it does, with the person reading elsewhere by then: neither is told.
 */
import type { ItemId, SessionView } from '@localix-code/contracts'
import { useMemo, useRef } from 'react'

import { isMadeHere } from '../lib/prompt-key.ts'

export function useSentHere(chat: Pick<SessionView, 'items' | 'queue'>): ItemId | undefined {
  const { items, queue } = chat
  const waited = useRef<Set<string>>(new Set())
  for (const { key } of queue) waited.current.add(key)
  const last = useMemo(
    () => items.findLast((item) => 'echo' in item && item.subagent === null)?.id,
    [items],
  )
  if (last === undefined || !isMadeHere(last) || waited.current.has(last)) return undefined
  return last
}
