/**
 * Tells the core which folder this page drafts a new chat in (`draft.folder`), so the options the
 * draft shows are that folder's: a host with several projects shows each page its own folder.
 * Said when the folder changes, not on every render.
 */
import { useEffect, useRef } from 'react'

import type { Intent } from '@localix-code/contracts'

export function useDraftFolder(post: (intent: Intent) => void, cwd: string | null): void {
  const latest = useRef(post)
  latest.current = post
  useEffect(() => {
    if (cwd !== null) latest.current({ type: 'draft.folder', cwd })
  }, [cwd])
}
