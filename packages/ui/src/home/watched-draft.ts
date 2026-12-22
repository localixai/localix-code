/**
 * The host as a screen's composer sees it, telling the screen whether its draft is blank: an
 * empty chat's start rows step back while something is typed or attached (`empty-draft.tsx`).
 */
import { useMemo, useState } from 'react'

import type { Draft, UiHost } from '../host.tsx'
import { blankDraft } from '../workspace/new-work.ts'

export function useWatchedDraft(
  host: UiHost,
  key: string,
): { readonly host: UiHost; readonly empty: boolean } {
  const [empty, setEmpty] = useState(() => blankDraft(host.readDraft(key)))
  const watched = useMemo<UiHost>(
    () => ({
      ...host,
      writeDraft: (written: string, draft: Draft) => {
        host.writeDraft(written, draft)
        if (written === key) setEmpty(blankDraft(draft))
      },
    }),
    [host, key],
  )
  return { host: watched, empty }
}
