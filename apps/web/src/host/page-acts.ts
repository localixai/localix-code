/**
 * Where a person's account act goes (TERM-122): in a window whose page signs in itself (a
 * browser, the phone app), Sign In and Sign Out are the page's own account's, and
 * never reach the machine the window is on: the machine's localixd keeps its own sign-in, which
 * the account's relay link and every other device of the account depend on (signed out, it would
 * drop off the relay, and the page with it). Every other act goes to the machine. A window with no
 * page account (the Mac's, showing its localixd's) sends them all to the machine.
 */
import type { Intent } from '@localix-code/contracts'

/** What of the page's account an act needs. */
export interface PageActs {
  readonly ask: () => void
  readonly signOut: () => Promise<void>
}

const OWN: Readonly<Partial<Record<Intent['type'], (account: PageActs) => void>>> = {
  'account.signin': (account) => account.ask(),
  'account.signout': (account) => void account.signOut(),
}

/** The act `intent` taken by the page's account where it is the account's own, else by `machine`. */
export const actOf =
  (account: PageActs | null, machine: (intent: Intent) => void) =>
  (intent: Intent): void => {
    const own = account === null ? undefined : OWN[intent.type]
    if (own !== undefined && account !== null) own(account)
    else machine(intent)
  }
