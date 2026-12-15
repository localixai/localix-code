/**
 * Sign-in first, on every host (TERM-122): before the page's Localix Account opens
 * (`page-account.ts`), the window is the gate's step alone (the ways to sign in, waiting, what
 * stopped it with Try Again); once it opens, the host's window is made from what it opened onto
 * (the session and the account's machines) and stays, never a gate again. Signed in, nothing else
 * holds it: this device joining the account's log goes on over the window, the code to check in
 * the join's dialog (`join-step.tsx`). A host whose window reaches its own machine with no relay
 * (the Mac, over its daemon's socket) is made as soon as the person is signed in (`signedIn`), and
 * its joining is approved by that machine with nothing shown (`this-machine-approve.ts`). Signing
 * out brings the ways in back.
 */
import { AccountGate as GateScreen } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { GateView, Opened } from '../src/host/account-gate.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { GateStep } from '../src/window/gate-step.tsx'
import { JoinStep } from '../src/window/join-step.tsx'

/** The window made, or why it could not be. */
type Made = { readonly window: ReactNode } | { readonly failed: string }

/** Whether the person is signed in at `view`: the device's own joining may still go on. */
const signedIn = (view: GateView): boolean => view.at === 'open' || view.at === 'enrol'

export function SignInFirst(props: {
  readonly account: PageAccount
  /** The host's window, once the account opened onto `opened`. */
  readonly open: (opened: Opened) => Promise<ReactNode>
  /** The host's window as soon as the person is signed in, where it needs nothing of the
   *  account's relay (the Mac's); none, the window waits for `open`. */
  readonly signedIn?: () => Promise<ReactNode>
  /** What this device is, in words: `this browser`, `this Mac`, `this phone`. */
  readonly self: string
}) {
  const { account, open, signedIn: early } = props
  const view = useSyncExternalStore(account.subscribe, () => account.gate.view())
  const opened = useSyncExternalStore(account.subscribe, account.opened)
  const [made, setMade] = useState<Made | null>(null)
  // The window is made once: a host's window holds its connection, and a second would be another.
  const started = useRef(false)
  const due = early ? signedIn(view) : opened !== null
  useEffect(() => {
    if (!due || started.current) return
    const making = early ? early() : opened === null ? null : open(opened)
    if (making === null) return
    started.current = true
    making.then(
      (window) => setMade({ window }),
      (error: unknown) => setMade({ failed: String(error) }),
    )
  }, [due, early, open, opened])
  // Once made, the window stays until the person signs out; this device joins over it, where the
  // host does not approve that itself.
  const shown = made !== null && view.at !== 'sign_in'
  if (shown && 'window' in made)
    return (
      <>
        {made.window}
        {early ? null : (
          <JoinStep
            view={view}
            gate={account.gate}
            on={opened?.machines.map((machine) => machine.name) ?? []}
            self={props.self}
          />
        )}
      </>
    )
  return (
    <div className="lx-ground lx-viewport">
      {shown ? (
        <GateScreen
          stage={{
            kind: 'stopped',
            why: 'This window could not open. Try again.',
            retry: () => location.reload(),
            signOut: () => void account.signOut(),
          }}
        />
      ) : (
        // Open but the window still being made: the gate's own wait.
        <GateStep view={view.at === 'open' ? { at: 'working' } : view} gate={account.gate} />
      )}
    </div>
  )
}
