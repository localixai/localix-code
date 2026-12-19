/**
 * The account of a page that holds its own tokens (the app on the Mac and the phone, which sign
 * in as a program by their own scheme): `session.ts`'s session behind the gate's port
 * (`account-port.ts`). The relay is asked with the bearer the page holds; a token the relay
 * refuses is asked anew once, and the session is over only when the issuer says the grant is
 * gone.
 */
import type { Computer } from '@localix-code/contracts'

import type { AccountWay, SignedIn, Watched } from './account-port.ts'
import { ComputersError } from './account-computers.ts'
import type { SessionDeps } from './session.ts'
import { AccountSession, forgetSession, keptProfile, signIn, signInUnderWay } from './session.ts'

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
}

/** Whether the relay refused the token itself, rather than being out of reach. */
const refusedToken = (error: unknown): boolean =>
  error instanceof ComputersError && (error.status === 401 || error.status === 403)

/** The signed-in port over a session that holds its token. */
function signedOf(session: AccountSession, deps: SessionDeps, of: ComputersOf): SignedIn {
  const { relay } = deps.config
  const ask = () => of.list(relay, session.token())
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
    refreshIfStale: () => session.refreshIfStale(),
    // Any authentication close or ticket refusal triggers a single-flight refresh so hosts
    // waiting on a fresh token recover immediately without waiting for the next timer.
    opened: () => {
      let ended = false
      return (how) => {
        if (ended) return
        ended = true
        if (how === 'auth') void session.refresh()
      }
    },
    signOut: () => session.signOut(),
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
