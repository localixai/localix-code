/**
 * The Localix Account in the app, on the phone and the Mac alike (TERM-120 stage 3, TERM-122):
 * the page's own account (`page-account.ts`) with an app's two edges, as an app on the person's
 * device signs in (RFC 8252): the authorization request leaves for the person's own browser (the
 * opener), never a view inside the app, and the answer comes back to the app by its own
 * private-use scheme (`ai.localix.code:/`, the app's identifier reversed as RFC 8252 7.1
 * asks), heard as the address the app was opened by. The refresh token is kept where the host
 * keeps the app's secrets (the phone shell's private files, `phone/kept.ts`; the Mac app's own
 * storage), so a session outlives the app's process.
 */
import type { DevicePlatform } from '@localix-code/transport-relay'
import type { AccountConfig } from './account-config.ts'
import { accountComputers, forgetComputer, seenComputers } from './account-computers.ts'
import type { PageAccount } from './page-account.ts'
import { pageAccount } from './page-account.ts'
import { pageSessionDeps } from './page-session.ts'
import type { TabStore } from './session.ts'
import { carriesAnswer } from './sign-in.ts'
import { ownDevice, renewSockets } from './relay-renew.ts'
import { tokenWay } from './token-account.ts'

/** The app's own scheme: where the issuer sends the person back, `ai.localix.code:/`. */
export const APP_SCHEME = 'ai.localix.code:'

/**
 * The Mac app's own page in the account's log: its name, and `browser`, the word the log tells a
 * page from a machine with. The log's record has no other mark, and a Mac's localixd is `macos`:
 * a page recorded as `macos` would stand among the account's machines as one nobody can reach. A
 * phone's page says `android`, which no machine is.
 */
export const MAC_PAGE: { readonly name: string; readonly platform: DevicePlatform } = {
  name: 'Localix Code on a Mac',
  platform: 'browser',
}

/** What the app gives the account: the browser and the addresses the app is opened by. */
export interface AppAccountDeps {
  readonly config: AccountConfig
  /** Opens an address in the person's own browser. */
  readonly browse: (url: string) => Promise<void>
  /** Hears each address the app is opened by (one now, at a cold start, then each later). */
  readonly returns: (heard: (url: string) => void) => void
  /** Where the session's refresh token and a sign-in under way are kept: the shell's
   *  (`kept.ts`), outside the page's storage, so they outlive the app's process. */
  readonly store: TabStore
  /** A fresh token: the account's machines connect again. */
  readonly refreshed: () => void
  /** Why the browser would not open, for the log. */
  readonly warn: (text: string) => void
  /** What this device is called in the account's log. */
  readonly name: string
  /** The system the app runs on, as the account's log records a device. */
  readonly platform: DevicePlatform
}

/** Whether an address the app was opened by is the issuer's answer to a sign-in. */
export const isReturn = (url: string): boolean =>
  url.startsWith(`${APP_SCHEME}/`) && carriesAnswer(url)

export function appAccount(deps: AppAccountDeps): PageAccount {
  const account: PageAccount = pageAccount({
    config: deps.config,
    // The app holds its own tokens: the session of `session.ts`, kept in the host's store.
    way: (hooks) =>
      tokenWay(pageSessionDeps(deps.config, hooks, deps.store), APP_SCHEME, {
        list: (relay, token) => accountComputers(relay, token),
        watch: (relay, token, wait, signal) => seenComputers(relay, token, { wait, signal }),
        forget: (relay, token, device) => forgetComputer(relay, token, device),
        renew: async (relay, token, scope) => renewSockets(relay, token, await ownDevice(scope)),
      }),
    go: (address) =>
      void deps.browse(address).catch((error: unknown) => {
        deps.warn(`opening the sign-in: ${String(error)}`)
        void account.gate.retry()
      }),
    returns: deps.returns,
    isReturn,
    refreshed: deps.refreshed,
    name: deps.name,
    platform: deps.platform,
    direct: false,
  })
  return account
}
