/**
 * The signed-in account as the gate and the hosts use it, whoever holds its token: the port
 * `AccountGate` is written against. Two ways stand behind it: the page that holds its own tokens
 * (`token-account.ts`, the app on the Mac and the phone, over `session.ts`), and the page whose
 * session service holds them (`service-account.ts`, the Web in a browser, the server's
 * `docs/SESSION.md`). Neither the gate nor a host asks which one it has.
 */
import type { Computer } from '@localix-code/contracts'
import type { Reach, Scope } from '@localix-code/transport-relay'

import type { Way } from './account-config.ts'
import type { Profile } from './profile.ts'

/** One answer of the account's computers watched (TERM-150): the list (null: unchanged at the
 *  relay's bound) with its revision (none from a relay that names none, which cannot be held),
 *  or the session gone. */
export type Watched =
  | 'ended'
  | { readonly computers: readonly Computer[] | null; readonly revision: string | null }

/** A session that is signed in. */
export interface SignedIn {
  /** Whose it is: the issuer, the account, the relay and the client, keying every kept thing. */
  readonly scope: Scope
  /** The relay's address. */
  readonly relay: string
  /** How what needs the account is asked of the relay, as it is now (a bearer read now, or the
   *  session service's asks). */
  readonly reach: () => Reach
  /** The account's computers, on their link or away (TERM-150); `'ended'` when the session is
   *  gone. Out of reach, it throws. */
  readonly computers: () => Promise<readonly Computer[] | 'ended'>
  /** The account's computers read now (`wait` null), or held by the relay until they change from
   *  the revision `wait` (the server's `docs/RELAY.md`, "Computers"); cancelled by `signal`. A
   *  refusal, the relay's `429`, a `5xx` or no network throws. */
  readonly watch: (wait: string | null, signal: AbortSignal) => Promise<Watched>
  /** Takes a computer that is not connected off the account's list: `removed`, or `linked` while
   *  it holds its link. Out of reach, it throws. */
  readonly forget: (device: string) => Promise<'removed' | 'linked'>
  /** Asks the account anew where the way holds a token (the token refreshed now); else nothing. */
  readonly refresh: () => Promise<void>
  /** Refreshes the token only when stale or missing (e.g. waking from sleep); absent where the
   *  session service holds no bearer in the page. */
  readonly refreshIfStale?: () => Promise<void>
  /** A socket to a machine opened: held open until the returned call, so the session keeps its
   *  sockets alive while one is open. */
  readonly opened: () => (how?: 'auth' | 'quiet') => void
  /** Signs out: the session ended where it is held, and forgotten here. */
  readonly signOut: () => Promise<void>
}

/** The way in to the account, before and around a session. */
export interface AccountWay {
  /** The ways the issuer offers to sign in, each one click. */
  readonly ways: readonly Way[]
  /** The address the page leaves for to sign in, by `way` when given, with nothing shown when
   *  `quiet`. */
  readonly signIn: (how: {
    readonly way?: Way | undefined
    readonly quiet?: boolean
  }) => Promise<string>
  /**
   * The session the page's address `href` brings back, or the one that stands already; null when
   * nobody is signed in. A sign-in refused is a `SignInError`; anything else thrown is the account
   * out of reach.
   */
  readonly returned: (href: string) => Promise<SignedIn | null>
  /** Whether a sign-in this page started may be waiting for its answer. */
  readonly underWay: () => boolean
  /** Who is signed in, as last said; null when nobody is, or nothing was said. */
  readonly profile: () => Profile | null
  /** Forgets what this page kept of a session it no longer holds. */
  readonly forget: () => void
}

/** What a way tells its page of a session: a fresh token, or the session's end (`refused`: the
 *  account ended it, said so). */
export interface WayHooks {
  readonly refreshed: () => void
  readonly signedOut: (refused: boolean) => void
}

/** Why a sign-in or a resumed session did not come about. */
export class SignInError extends Error {
  constructor(readonly reason: string) {
    super(`sign-in failed: ${reason}`)
  }
}
