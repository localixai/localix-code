/**
 * The sign-in put off, as the host's first screen keeps it (TERM-162): while it is, the host's
 * window without the account stands in the sign-in's place; the person asking for the account
 * (Sign In in the window, or a sign-in's answer coming back) gives way to the ways in again, and
 * forgets the choice. The choice itself is kept by `src/host/sign-in-later.ts`.
 */
import { consoleLog, logFailure } from '@localix-code/runtime'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { PageAccount } from '../src/host/page-account.ts'
import type { SignInLater } from '../src/host/sign-in-later.ts'
import { putOff } from '../src/host/sign-in-later.ts'

/** The kept choice, and the host's window without the account. */
export interface Later {
  readonly kept: SignInLater
  readonly window: () => Promise<ReactNode>
}

/** Whether the window stands without the account now, and Not Now; none where the host has no
 *  window of its own. Put off at the count of asks it was put off at: the next ask ends it. */
export function usePutOff(
  account: PageAccount,
  later: Later | undefined,
): { readonly off: boolean; readonly choose: (() => void) | undefined } {
  const asks = useSyncExternalStore(account.subscribe, account.asks)
  const [offAt, setOffAt] = useState<number | null>(() =>
    later !== undefined &&
    putOff(later.kept, { expected: account.expected, asked: account.asked() })
      ? account.asks()
      : null,
  )
  const off = offAt !== null && offAt === asks
  useEffect(() => {
    if (offAt !== null && !off) later?.kept.forget()
  }, [offAt, off, later])
  const choose = useCallback(() => {
    later?.kept.choose()
    setOffAt(account.asks())
  }, [later, account])
  return { off, choose: later === undefined ? undefined : choose }
}

/** Writes why the host's window could not be made to the page's log: the screen says only that it
 *  could not. */
export const windowNotMade = logFailure(consoleLog, "the host's window could not be made")

/** What `make` gives, once it has, else `failed`: the host's window is made once, as it is
 *  mounted. */
export function Awaited(props: {
  readonly make: () => Promise<ReactNode>
  readonly failed: () => ReactNode
}) {
  const [node, setNode] = useState<ReactNode>(null)
  const { make } = props
  // Read as it fails, so a new `failed` at each draw does not make the window again.
  const failed = useRef(props.failed)
  failed.current = props.failed
  useEffect(() => {
    let live = true
    make().then(
      (made) => {
        if (live) setNode(made)
      },
      (error: unknown) => {
        windowNotMade(error)
        if (live) setNode(failed.current())
      },
    )
    return () => {
      live = false
    }
  }, [make])
  return node
}
