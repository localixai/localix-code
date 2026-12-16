/**
 * The account of a page that holds its own tokens (the app on the Mac and the phone, which sign
 * in as a program by their own scheme): `session.ts`'s session behind the gate's port
 * (`account-port.ts`). The relay is asked with the bearer the page holds; a token the relay
 * refuses is asked anew once, and the session is over only when the issuer says the grant is
 * gone.
 */
import type { AccountWay, SignedIn } from './account-port.ts'
import type { AccountMachine } from './account-machines.ts'
import { MachinesError } from './account-machines.ts'
import type { SessionDeps } from './session.ts'
import { AccountSession, forgetSession, keptProfile, signIn, signInUnderWay } from './session.ts'

/** The relay's list of the account's machines, asked with a bearer. */
export type MachinesOf = (relay: string, token: string) => Promise<readonly AccountMachine[]>

/** Whether the relay refused the token itself, rather than being out of reach. */
const refusedToken = (error: unknown): boolean =>
  error instanceof MachinesError && (error.status === 401 || error.status === 403)

/** The signed-in port over a session that holds its token. */
function signedOf(session: AccountSession, deps: SessionDeps, of: MachinesOf): SignedIn {
  const { relay } = deps.config
  const ask = () => of(relay, session.token())
  return {
    scope: session.scope,
    relay,
    reach: () => ({ relay, token: session.token() }),
    machines: async () => {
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
    // The session's own timer keeps its token fresh, open sockets or none.
    opened: () => () => undefined,
    signOut: () => session.signOut(),
  }
}

/** The way in of a page that signs in itself, sent back to `origin` (its address, or the app's
 *  scheme), the account's machines asked of the relay by `machines`. */
export function tokenWay(deps: SessionDeps, origin: string, machines: MachinesOf): AccountWay {
  return {
    ways: deps.config.ways,
    signIn: (how) => signIn(deps, origin, how),
    returned: async (href) => {
      const session = await AccountSession.returned(deps, href)
      return session === null ? null : signedOf(session, deps, machines)
    },
    underWay: () => signInUnderWay(deps),
    profile: () => keptProfile(deps),
    forget: () => forgetSession(deps),
  }
}
