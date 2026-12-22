/**
 * Sign-in first, on every host (TERM-122): before the page's Localix Account opens
 * (`page-account.ts`), the page's first frame is the window's skeleton where this device is most
 * likely signed in, else the ways in, at once (`first-frame.ts`); never a sentence that waits.
 * Once it opens, the host's window is made from what it opened onto (the session and the
 * account's machines) and takes the skeleton's place, never a gate again. Signed in, nothing else
 * holds it: this device joining the account's log goes on over the window, the code to check in
 * the join's dialog (`join-step.tsx`). A host whose window reaches its own machine with no relay
 * (the Mac, over its daemon's socket) is made as soon as the person is signed in (`signedIn`); its
 * joining is let in, as every device's is, by a person typing its code. Signing out brings the
 * ways in back. A host whose window has machines of its own offers Not Now, and its window opens
 * without the account until the person asks for it (`sign-in-later.tsx`, TERM-162).
 */
import { admitsByLog } from '@localix-code/contracts'
import { AccountGate as GateScreen, WindowSkeleton } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { GateView, Opened } from '../src/host/account-gate.ts'
import type { WindowPlace } from '../src/host/kept-place.ts'
import { keptPlace } from '../src/host/kept-place.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { Later } from './sign-in-later.tsx'
import { Awaited, usePutOff, windowNotMade } from './sign-in-later.tsx'
import { firstFrame, signedIn } from '../src/window/first-frame.ts'
import { GateStep } from '../src/window/gate-step.tsx'
import { JoinStep } from '../src/window/join-step.tsx'

/** The window made, or that it could not be (why is in the page's log). */
type Made = { readonly window: ReactNode } | { readonly failed: true }

/** The ways in, as the gate says them, or as the account offers them while it is asked. */
const waysOf = (view: GateView, account: PageAccount): GateView =>
  view.at === 'sign_in' ? view : { at: 'sign_in', ways: account.config.ways, refused: null }

/** The side's width the window was last drawn at, where it was kept. */
const sideOf = (kept: WindowPlace | null) => (kept?.side === undefined ? {} : { side: kept.side })

/** The host's window, made once when the account is open (or, for a host that needs nothing of
 *  the relay, as soon as the person is signed in): a window holds its connection, and a second
 *  would be another. */
function useMade(
  props: Pick<Parameters<typeof SignInFirst>[0], 'open' | 'signedIn'>,
  view: GateView,
  opened: Opened | null,
): Made | null {
  const { open, signedIn: early } = props
  const [made, setMade] = useState<Made | null>(null)
  const startedFor = useRef<object | boolean | null>(null)
  const key: object | boolean | null = early ? (signedIn(view) ? true : null) : opened
  useEffect(() => {
    if (key === null) {
      if (startedFor.current !== null) {
        startedFor.current = null
        setMade(null)
      }
      return
    }
    if (startedFor.current === key) return
    const making = early ? early() : opened === null ? null : open(opened)
    if (making === null) return
    startedFor.current = key
    making.then(
      (window) => {
        if (startedFor.current === key) setMade({ window })
      },
      (error: unknown) => {
        windowNotMade(error)
        if (startedFor.current === key) setMade({ failed: true })
      },
    )
  }, [key, early, open, opened])
  return made
}

export function SignInFirst(props: {
  readonly account: PageAccount
  /** The host's window, once the account opened onto `opened`. */
  readonly open: (opened: Opened) => Promise<ReactNode>
  /** The host's window as soon as the person is signed in, where it needs nothing of the
   *  account's relay (the Mac's); none, the window waits for `open`. */
  readonly signedIn?: () => Promise<ReactNode>
  /** What this device is, in words: `this browser`, `this Mac`, `this phone`. */
  readonly self: string
  /** Where the host's window has machines of its own (the Mac, the phone): the kept choice to put
   *  the sign-in off, and that window without the account (TERM-162). */
  readonly later?: Later
}) {
  const { account } = props
  const putOffNow = usePutOff(account, props.later)
  const view = useSyncExternalStore(account.subscribe, () => account.gate.view())
  const opened = useSyncExternalStore(account.subscribe, account.opened)
  const made = useMade(props, view, opened)
  // Where the window last stood, read once: the skeleton names it and stands at its side's width.
  const [kept] = useState(() => keptPlace(localStorage))
  const [waysShown, setWaysShown] = useState(false)
  const facts = { made: made !== null, expected: account.expected, waysShown }
  const frame = firstFrame(view, facts)
  useEffect(() => {
    if (frame === 'ways') setWaysShown(true)
  }, [frame])
  if (putOffNow.off && props.later)
    return <Awaited make={props.later.window} failed={() => <WindowFailed account={account} />} />
  if (frame === 'skeleton') return <WindowSkeleton at={kept} {...sideOf(kept)} />
  if (frame === 'window' && made !== null && 'window' in made)
    return (
      <>
        {made.window}
        <JoinStep
          view={view}
          gate={account.gate}
          on={
            opened?.computers
              .filter((computer) => computer.online && admitsByLog(computer))
              .map((computer) => computer.name) ?? []
          }
          self={props.self}
        />
      </>
    )
  if (frame === 'window') return <WindowFailed account={account} />
  return (
    <div className="lx-ground lx-viewport">
      <div data-window-drag="" aria-hidden="true" />
      {/* The ways in while the account is asked behind them, or the gate's own step. */}
      <GateStep
        view={frame === 'ways' ? waysOf(view, account) : view}
        gate={account.gate}
        later={putOffNow.choose}
      />
    </div>
  )
}

/** The host's window could not be made: said, with Try Again and Sign Out. */
function WindowFailed({ account }: { readonly account: PageAccount }) {
  return (
    <div className="lx-ground lx-viewport">
      <div data-window-drag="" aria-hidden="true" />
      <GateScreen
        stage={{
          kind: 'stopped',
          why: 'This window could not open. Try again.',
          retry: () => location.reload(),
          signOut: () => void account.signOut(),
        }}
      />
    </div>
  )
}
