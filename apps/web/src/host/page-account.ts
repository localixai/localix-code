/**
 * The Localix Account of a page, for every host (TERM-120): the way in (`AccountGate`) over the
 * host's way to the account (`account-port.ts`: the Web's session service, or the app's own
 * tokens, PKCE by its scheme), with the host's own edges given in: how the page leaves to sign in
 * (the tab itself, or the person's browser) and the addresses an answer comes back by. The gate's
 * first pass runs as the page starts and never holds the window: the window shows at once, the
 * account's place in it said by `view` as the pass goes.
 * The gate's own steps (the ways, the code to approve, what stopped it) show only once the person
 * asked (`asked`): Sign In, or an answer coming back.
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import type { DevicePlatform } from '@localix-code/transport-relay'
import { Conflict, enroll, forgetLog, webCrypto } from '@localix-code/transport-relay'

import type { AccountConfig } from './account-config.ts'
import type { GateDeps, Opened } from './account-gate.ts'
import { AccountGate } from './account-gate.ts'
import type { AccountWay, WayHooks } from './account-port.ts'
import { accountViewOf } from './account-view.ts'
import { followWake } from './lifecycle.ts'
import { followStuck } from './page-errors.ts'

export interface PageAccountDeps {
  readonly config: AccountConfig
  /** The host's way to the account, told of the session's fresh tokens and its end. */
  readonly way: (hooks: WayHooks) => AccountWay
  /** Leaves to sign in at `address`; a failure to leave is the host's to say. */
  readonly go: (address: string) => void
  /** Hears each address the page is opened by (its own now; on a phone, each later one too). */
  readonly returns: (heard: (url: string) => void) => void
  /** Whether an address the page was opened by is the issuer's answer to a sign-in. */
  readonly isReturn: (url: string) => boolean
  /** A fresh token: the account's machines connect again. */
  readonly refreshed: () => void
  /** What this device is called in the account's trust log. */
  readonly name: string
  /** What it is there: an app says its system; none, a page in a browser. */
  readonly platform?: DevicePlatform
  /** Sign In leaves for the issuer at once, its own page offering the ways (a browser); else
   *  the gate's steps show the ways first (the phone app). */
  readonly direct: boolean
  /** Whether the account service answers, asked before leaving for it; none, not asked. */
  readonly probe?: () => Promise<boolean>
  /** A sign-in with nothing shown for a tab with no session (`GateDeps.silent`); none, never. */
  readonly silent?: GateDeps['silent']
  /** Whether this device is most likely signed in as the page starts (it signed in before, or is
   *  back from leaving to sign in); none, whether the way in keeps a session. */
  readonly expected?: () => boolean
}

export interface PageAccount {
  readonly gate: AccountGate
  readonly config: AccountConfig
  /** Whether this device was most likely signed in as the page started: its first frame is the
   *  window's skeleton, not the ways in (`window/first-frame.ts`). */
  readonly expected: boolean
  /** Whether the person asked for the account in this run (the gate's steps are shown). */
  readonly asked: () => boolean
  /** How many times the account was asked for in this run (Sign In, or an answer coming back):
   *  a window opened with the sign-in put off gives way to the gate at the next (TERM-162). */
  readonly asks: () => number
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
  let asks = 0
  let opened: Opened | null = null
  // The issuer's answer while the gate reads it; the page's own address carries none.
  let answer = globalThis.location.href
  const way = deps.way({
    refreshed: deps.refreshed,
    signedOut: (refused) => gate.sessionEnded(refused),
  })
  // Read before the first pass: a sign-in kept, under way, or the host's own word.
  const expected = deps.expected?.() ?? (way.profile() !== null || way.underWay())
  const gate: AccountGate = new AccountGate({
    account: way,
    href: () => answer,
    go: deps.go,
    enroll: (ask) =>
      enroll(webCrypto, {
        ...ask,
        name: deps.name,
        ...(deps.platform === undefined ? {} : { platform: deps.platform }),
      }),
    kept: { conflicts: (error) => error instanceof Conflict, startOver: forgetLog },
    ...(deps.probe ? { probe: deps.probe } : {}),
    ...(deps.silent ? { silent: deps.silent } : {}),
    // Out of reach, the gate goes again as the page may reach the account again.
    wake: (again) => followWake(globalThis.window, again),
  })
  const pass = () => void gate.open().finally(() => (answer = globalThis.location.href))
  gate.subscribe(() => {
    opened = gate.current()
    tell()
  })
  // Where a person is stuck on the way in, Sentry hears its kind (where the build names a project).
  followStuck(gate)
  let answered = false
  deps.returns((url) => {
    // An address already read (Android keeps the one the app was last opened by) is nothing new.
    if (!deps.isReturn(url) || !way.underWay()) return
    answered = true
    answer = url
    asked = true
    asks += 1
    tell()
    pass()
  })
  // No answer came back: the session this host kept, if any, is resumed quietly.
  if (!answered) pass()
  return {
    gate,
    config: deps.config,
    expected,
    asked: () => asked,
    asks: () => asks,
    opened: () => opened,
    view: () =>
      accountViewOf({
        view: gate.view(),
        profile: way.profile(),
        asked,
        issuer: deps.config.issuer,
      }),
    ask: () => {
      const at = gate.view().at
      if (at === 'stopped' || at === 'refused') void gate.retry()
      // A browser leaves for the issuer at once; should it not answer, the step says so.
      if (deps.direct && at === 'sign_in') void gate.start()
      asked = true
      asks += 1
      tell()
    },
    signOut: () => gate.signOut(),
    subscribe: (heard) => {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
  }
}
