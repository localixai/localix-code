/**
 * The tab row's ways out of its window: torn out (`tear-out.ts`), the document of the tab (the
 * pane in use of a split) goes to a new window with its work session and this window lets it go;
 * carried into another open window (`tab-carry.ts`), that window takes it and this one lets it go on
 * its word. So one tab is in one window at a time, and a terminal's shell lives on in the window it
 * went to. None where the host opens no other window.
 */
import { useEffect, useRef } from 'react'

import type { Work } from './front.ts'
import { docKey } from './docs.ts'
import { followTaken } from './tab-carry.ts'
import type { Carry } from './tear-out.ts'

function tearWay(
  work: Work,
  session: string,
  newWindow: ((carry: Carry | null) => void) | undefined,
): ((key: string) => void) | undefined {
  if (newWindow === undefined) return undefined
  return (key) => {
    const doc = work.docs.docs.find((each) => docKey(each) === key)
    if (doc === undefined) return
    newWindow({ doc, session })
    work.release(key)
  }
}

/** The row's ways to other windows: torn out, and the session a dragged tab carries; none where
 *  the host opens no other window. */
export function windowWays(
  work: Work,
  session: string,
  newWindow: ((carry: Carry | null) => void) | undefined,
): { readonly tearOut?: (key: string) => void; readonly session?: string } {
  const tearOut = tearWay(work, session, newWindow)
  return tearOut === undefined ? {} : { tearOut, session }
}

/** Lets go of each tab of this window another window took, its terminal's shell kept, while the
 *  page has other windows. */
export function useTakenAway(work: Work, windows: boolean): void {
  const release = useRef(work.release)
  release.current = work.release
  useEffect(() => (windows ? followTaken((key) => release.current(key)) : undefined), [windows])
}
