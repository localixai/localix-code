/**
 * The app's own localixd (`this-machine`, This Mac's now) and the account the app signed in to (TERM-122): the app signs in as a page
 * (`app-account.ts`), and its own localixd is to be a machine of the same account. Once the
 * daemon says where its sign-in stands, one step follows: signed out (or asked to sign in again)
 * in the run the person signed the app in, its sign-in is begun (`auth/begin`) and its page opened
 * in the person's browser, where the account's session is already open (localixd opens no browser
 * of its own); signed in to the same account, nothing; to another, the window says so and offers
 * to switch, never switching by itself. An app opened already signed in begins nothing: a browser
 * coming to the front at every launch is not the app's to cause, and Settings' Localix Account
 * offers the machine's Sign In. Who is who is told by the address the account gives.
 */
import type { AccountState, Intent, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'

/** What the daemon's account asks of the app now. */
export type DaemonStep =
  /** Not yet known, or a sign-in under way: wait. */
  | { readonly kind: 'wait' }
  /** Signed out: begin its sign-in, once. */
  | { readonly kind: 'sign-in' }
  /** Signed in to the app's account. */
  | { readonly kind: 'same' }
  /** Signed in to another account: say whose, and offer to switch. */
  | { readonly kind: 'other'; readonly daemon: string }

/** The one step that begins the daemon's sign-in: the app acts on this value, once. */
const SIGN_IN: DaemonStep = { kind: 'sign-in' }

/** The step each state of the daemon's sign-in asks for, given its address and the app's. */
const BY_STATE: {
  readonly [S in AccountState]: (email: string | null, page: string) => DaemonStep
} = {
  signedOut: () => SIGN_IN,
  needsLogin: () => SIGN_IN,
  signingIn: () => ({ kind: 'wait' }),
  signedIn: (email, page) => {
    if (email === null) return { kind: 'wait' }
    return email.toLowerCase() === page.toLowerCase()
      ? { kind: 'same' }
      : { kind: 'other', daemon: email }
  },
}

/** Where the daemon's account stands against the app's (`page`, its address; null: unknown). */
export function daemonStep(daemon: LocalixAccountView | null, page: string | null): DaemonStep {
  // `NO_ACCOUNT` itself: the daemon has not said anything of its account yet.
  if (daemon === null || daemon === NO_ACCOUNT || page === null) return { kind: 'wait' }
  return BY_STATE[daemon.state](daemon.email, page)
}

/** What the follower is given: the window's store of the daemon, the app's address, whether
 *  the person signed the app in during this run, the daemon's acts, who hears the other account,
 *  and the person's browser. */
export interface DaemonFollow {
  readonly store: PageStore
  readonly page: () => string | null
  readonly asked: () => boolean
  readonly act: (intent: Intent) => void
  readonly other: (daemon: string | null) => void
  readonly open: (url: string) => void
}

/**
 * Follows the daemon's account and begins its sign-in once, when it is signed out and the person
 * signed the app in during this run (`asked`); `other` hears
 * each change of the account it is signed in to instead (null: none such). A sign-in the app
 * began (by itself, or the person's Switch) opens its page in the person's browser, once each:
 * localixd opens none, and the browser's open session at the account brings it straight back.
 */
export function followDaemonAccount(follow: DaemonFollow): {
  readonly switch: () => void
  readonly stop: () => void
} {
  const { store, page, asked, act, other, open } = follow
  let begun = false
  let opened: string | null = null
  const begin = () => {
    begun = true
    act({ type: 'account.signin', how: 'browser' })
  }
  const check = () => {
    const { view } = store.snapshot()
    const ready = view.connection.phase === 'ready'
    const step = daemonStep(ready ? view.account : null, page())
    other('daemon' in step ? step.daemon : null)
    // An attempt stands only while a sign-in waits (the core clears it at every other state).
    const url = view.account.attempt?.url ?? null
    if (begun && url !== null && url !== opened) {
      opened = url
      open(url)
    }
    if (step === SIGN_IN && !begun && asked()) begin()
  }
  const stop = store.subscribe(check)
  check()
  return {
    switch: () => {
      act({ type: 'account.signout' })
      begin()
    },
    stop,
  }
}
