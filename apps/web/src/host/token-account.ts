/**
 * The account of a page that holds its own tokens (the app on the Mac and the phone, which sign
 * in as a program by their own scheme): `session.ts`'s session behind the gate's port
 * (`account-port.ts`). The relay is asked with the bearer the page holds; a token the relay
 * refuses is asked anew once, and the session is over only when the issuer says the grant is
 * gone.
 */
import type { Computer } from '@localix-code/contracts'
import type { Scope } from '@localix-code/transport-relay'
import { RelayError } from '@localix-code/transport-relay'

import type { AccountWay, SignedIn, Watched } from './account-port.ts'
import {
  accountComputers,
  ComputersError,
  forgetComputer,
  seenComputers,
} from './account-computers.ts'
import { ownDevice, renewSockets } from './relay-renew.ts'
import { Keeper } from './service-keep.ts'
import type { SessionDeps } from './session.ts'
import { AccountSession, forgetSession, keptProfile, signIn, signInUnderWay } from './session.ts'
import { claimsOf } from './tokens.ts'

/** What a page that holds its token asks the relay of the account's computers, with a bearer. */
export interface ComputersOf {
  readonly list: (relay: string, token: string) => Promise<readonly Computer[]>
  /** The list read now or held until it changes (`account-computers.ts`, `seenComputers`). */
  readonly watch: (
    relay: string,
    token: string,
    wait: string | null,
    signal: AbortSignal,
  ) => Promise<Watched>
  readonly forget: (relay: string, token: string, device: string) => Promise<'removed' | 'linked'>
  /** Moves the deadline of this device's sockets in `scope` to `token`'s end (`relay-renew.ts`);
   *  the new one, in unix seconds. */
  readonly renew: (relay: string, token: string, scope: Scope) => Promise<number>
}

/** The asks of the relay itself. */
export const RELAY_COMPUTERS: ComputersOf = {
  list: (relay, token) => accountComputers(relay, token),
  watch: (relay, token, wait, signal) => seenComputers(relay, token, { wait, signal }),
  forget: (relay, token, device) => forgetComputer(relay, token, device),
  renew: async (relay, token, scope) => renewSockets(relay, token, await ownDevice(scope)),
}

/** Whether the relay refused the token itself, rather than being out of reach: the list read says
 *  so by its own error, the list watched by the relay's (`account-computers.ts`). */
const refusedToken = (error: unknown): boolean =>
  (error instanceof ComputersError || error instanceof RelayError) &&
  (error.status === 401 || error.status === 403)

/** The signed-in port over a session that holds its token. */
function signedOf(session: AccountSession, deps: SessionDeps, of: ComputersOf): SignedIn {
  const { relay } = deps.config
  const ask = () => of.list(relay, session.token())
  const keeper = new Keeper({
    now: deps.now,
    at: deps.at,
    keep: async () => {
      await session.refreshIfStale()
      return of.renew(relay, session.token(), session.scope)
    },
    // A socket that ended at its deadline, or was closed for its token: a fresh one, once.
    lapsed: () => void session.refresh(),
  })
  return {
    scope: session.scope,
    relay,
    reach: () => ({ relay, token: session.token() }),
    forget: (device) => of.forget(relay, session.token(), device),
    watch: async (wait, signal) => {
      try {
        return await of.watch(relay, session.token(), wait, signal)
      } catch (error) {
        if (!refusedToken(error) || signal.aborted) throw error
        await session.refresh()
        if (session.token() === '') return 'ended'
        return of.watch(relay, session.token(), wait, signal)
      }
    },
    computers: async () => {
      // Out of reach throws as it came; a refused token is asked anew once.
      const first = await ask().catch((error: unknown) => {
        if (refusedToken(error)) return 'refused' as const
        throw error
      })
      if (first !== 'refused') return first
      await session.refresh()
      if (session.token() === '') return 'ended'
      // A fresh token the relay still refuses says nothing of the session (the relay's own keys
      // or clock): out of reach, tried again, never a sign-out a new sign-in would only repeat.
      return ask()
    },
    refresh: () => session.refresh(),
    refreshIfStale: () => {
      keeper.wake()
      return session.refreshIfStale()
    },
    // A socket opened lives until the token it was asked with ends; that deadline is kept.
    opened: () => {
      const release = keeper.opened()
      const exp = claimsOf(session.token())?.exp
      if (exp !== undefined) keeper.told(exp)
      return release
    },
    signOut: () => {
      keeper.stop()
      return session.signOut()
    },
  }
}

/** The way in of a page that signs in itself, sent back to `origin` (its address, or the app's
 *  scheme), the account's computers asked of the relay by `computers`. */
export function tokenWay(deps: SessionDeps, origin: string, computers: ComputersOf): AccountWay {
  return {
    ways: deps.config.ways,
    signIn: (how) => signIn(deps, origin, how),
    returned: async (href) => {
      const session = await AccountSession.returned(deps, href)
      return session === null ? null : signedOf(session, deps, computers)
    },
    underWay: () => signInUnderWay(deps),
    profile: () => keptProfile(deps),
    forget: () => forgetSession(deps),
  }
}
