/**
 * The Localix Account a page signs in to itself, for every host (TERM-120): the Web's way in
 * (`AccountGate`, the session, PKCE as the page client `localix-web`), with the host's own edges
 * given in: where the issuer sends the person back (the page's origin in a browser, the app's
 * scheme on a phone), how the page leaves for it (the tab itself, or the phone's browser), the
 * addresses an answer comes back by, and where the session is kept (the tab's `sessionStorage`,
 * or the phone shell's files). The gate's first pass runs as the page starts and never holds the
 * window: the window shows at once, the account's place in it said by `view` as the pass goes.
 * The gate's own steps (the ways, the code to approve, what stopped it) show only once the person
 * asked (`asked`): Sign In, or an answer coming back.
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { Conflict, enroll, forgetLog, webCrypto } from '@localix-code/transport-relay'

import type { AccountConfig } from './account-config.ts'
import type { GateDeps, Opened } from './account-gate.ts'
import { AccountGate } from './account-gate.ts'
import { accountMachines } from './account-machines.ts'
import { accountViewOf } from './account-view.ts'
import { followWake } from './lifecycle.ts'
import { logMachines } from './log-machines.ts'
import { pageSessionDeps } from './page-session.ts'
import type { TabStore } from './session.ts'
import { keptProfile, signInUnderWay } from './session.ts'

export interface PageAccountDeps {
  readonly config: AccountConfig
  /** Where the issuer sends the person back: the page's address (its origin and folder), or the
   *  app's own scheme. */
  readonly origin: string
  /** Leaves for the issuer's `address`; a failure to leave is the host's to say. */
  readonly go: (address: string) => void
  /** Hears each address the page is opened by (its own now; on a phone, each later one too). */
  readonly returns: (heard: (url: string) => void) => void
  /** Whether an address the page was opened by is the issuer's answer to a sign-in. */
  readonly isReturn: (url: string) => boolean
  /** Where the session's refresh token and a sign-in under way are kept. */
  readonly store: TabStore
  /** A fresh token: the account's machines connect again. */
  readonly refreshed: () => void
  /** What this device is called in the account's trust log. */
  readonly name: string
  /** Sign In leaves for the issuer at once, its own page offering the ways (a browser); else
   *  the gate's steps show the ways first (the phone app). */
  readonly direct: boolean
  /** Whether the account service answers, asked before leaving for it; none, not asked. */
  readonly probe?: () => Promise<boolean>
  /** A sign-in with nothing shown for a tab with no session (`GateDeps.silent`); none, never. */
  readonly silent?: GateDeps['silent']
}

export interface PageAccount {
  readonly gate: AccountGate
  readonly config: AccountConfig
  /** Whether the person asked for the account in this run (the gate's steps are shown). */
  readonly asked: () => boolean
  /** The session and the account's machines, once the gate opened; null before. */
  readonly opened: () => Opened | null
  /** The account as the window shows it (`account-view.ts`). */
  readonly view: () => LocalixAccountView
  /** The person chose Sign In (or Try Again): from where the gate stands. */
  readonly ask: () => void
  /** Signs out: the session revoked and forgotten, the ways in again. */
  readonly signOut: () => Promise<void>
  /** Hears every change of the above. */
  readonly subscribe: (heard: () => void) => () => void
}

export function pageAccount(deps: PageAccountDeps): PageAccount {
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const heard of listeners) heard()
  }
  let asked = false
  let opened: Opened | null = null
  // The issuer's answer while the gate reads it; the page's own address carries none.
  let answer = globalThis.location.href
  const session = pageSessionDeps(
    deps.config,
    { refreshed: deps.refreshed, signedOut: (refused) => gate.sessionEnded(refused) },
    deps.store,
  )
  const gate: AccountGate = new AccountGate({
    session,
    origin: deps.origin,
    href: () => answer,
    go: deps.go,
    machines: (relay, token) => accountMachines(relay, token),
    enroll: (ask) => enroll(webCrypto, { ...ask, name: deps.name }),
    kept: { conflicts: (error) => error instanceof Conflict, startOver: forgetLog },
    offline: (relay, token, scope) => logMachines({ relay, token }, scope),
    ...(deps.probe ? { probe: deps.probe } : {}),
    ...(deps.silent ? { silent: deps.silent } : {}),
    // Out of reach, the gate goes again as the page may reach the account again.
    wake: (again) => followWake(globalThis.window, again),
  })
  const pass = () => void gate.open().finally(() => (answer = globalThis.location.href))
  void gate.ready.then((done) => {
    opened = done
    tell()
  })
  gate.subscribe(tell)
  let answered = false
  deps.returns((url) => {
    // An address already read (Android keeps the one the app was last opened by) is nothing new.
    if (!deps.isReturn(url) || !signInUnderWay(session)) return
    answered = true
    answer = url
    asked = true
    tell()
    pass()
  })
  // No answer came back: the session this host kept, if any, is resumed quietly.
  if (!answered) pass()
  return {
    gate,
    config: deps.config,
    asked: () => asked,
    opened: () => opened,
    view: () =>
      accountViewOf({
        view: gate.view(),
        profile: keptProfile(session),
        asked,
        issuer: deps.config.issuer,
      }),
    ask: () => {
      const at = gate.view().at
      if (at === 'stopped' || at === 'refused') void gate.retry()
      // A browser leaves for the issuer at once; should it not answer, the step says so.
      if (deps.direct && at === 'sign_in') void gate.start()
      asked = true
      tell()
    },
    signOut: () => gate.signOut(),
    subscribe: (heard) => {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
  }
}
