/**
 * What the host says over the composer for something the person just did (`said`: files that
 * could not be attached, and why): one warning line, the newest in place of the one before, which
 * the person hides with ×. It is heard while the composer is on screen, where the person is.
 */
import { useEffect, useState } from 'react'

import { listenTo } from '../composer/signals.ts'
import { useHost } from '../host.tsx'
import type { Alert } from './alert.ts'

export function useSaidAlert(): Alert | null {
  const host = useHost()
  const [text, setText] = useState<string | null>(null)
  useEffect(() => listenTo(host, { said: (signal) => setText(signal.text) }), [host])
  if (text === null) return null
  return {
    tone: 'warning',
    icon: 'warn',
    text,
    aside: null,
    action: null,
    hide: () => setText(null),
  }
}
