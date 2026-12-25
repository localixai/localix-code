/**
 * What came of something the person just did, over the composer of the chat it was done in: one
 * warning line, which the person hides with ×. The host says it (`said`: files that could not be
 * attached, and why), the newest in place of the one before, heard while the composer is on screen,
 * where the person is. Or a message did not go, and its words are back in the draft with why: that is
 * the draft's own (`Draft.said`), so it waits there for the person and goes when they send it again.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import { listenTo } from '../composer/signals.ts'
import { useHost } from '../host.tsx'
import type { Alert } from './alert.ts'

const line = (text: string, hide: () => void): Alert => ({
  tone: 'warning',
  icon: 'warn',
  text,
  aside: null,
  action: null,
  hide,
})

const UNHEARD = () => () => undefined

/** The line over the chat whose draft is `key`. */
export function useSaidAlert(key: string): Alert | null {
  const host = useHost()
  const [heard, setHeard] = useState<{ readonly key: string; readonly text: string } | null>(null)
  useEffect(() => listenTo(host, { said: ({ text }) => setHeard({ key, text }) }), [host, key])
  const read = useCallback(() => host.readDraft(key).said, [host, key])
  const why = useSyncExternalStore(host.followDrafts ?? UNHEARD, read)
  if (heard?.key === key) return line(heard.text, () => setHeard(null))
  if (why === undefined) return null
  return line(why, () => {
    const { said: _hidden, ...draft } = host.readDraft(key)
    host.writeDraft(key, draft)
  })
}
