/**
 * Where the Web's account lives, in one place: the account service that signs the person in
 * (the issuer), the relay that reaches the account's machines, and the Web's own client there
 * (`localix-web`, a page client: public, PKCE, answered cross-origin from its redirect URIs'
 * origins; localix-platform `docs/CONTRACT.md` sections 1 and 11). The relay is the access
 * token's audience (`resource`), so a token the page holds is the relay's alone.
 */

/** The upstreams a person may sign in with at the issuer, in the order they are offered. */
const WAYS = ['github', 'google'] as const
export type Way = (typeof WAYS)[number]

export interface AccountConfig {
  /** The account service, `https://…` (or `http` on a loopback host), no slash at its end. */
  readonly issuer: string
  /** The relay's address: the tokens' `aud`, the prefix of its endpoints. */
  readonly relay: string
  /** The Web's client id at the issuer. */
  readonly clientId: string
  /** The ways the issuer offers to sign in, each one click (`provider`). */
  readonly ways: readonly Way[]
}

/** The Web's client id, the same at every issuer. */
const WEB_CLIENT = 'localix-web'

/** The platform run on this computer (localix-platform `scripts/local up`). */
export const LOCAL_STACK: AccountConfig = {
  issuer: 'http://localhost:8787',
  relay: 'http://localhost:8787/relay',
  clientId: WEB_CLIENT,
  ways: WAYS,
}

/** The lab's platform, id.localix.ai: the account every build signs in to by default. */
export const PLATFORM: AccountConfig = {
  issuer: 'https://id.localix.ai',
  relay: 'https://code.localix.ai/relay',
  clientId: WEB_CLIENT,
  ways: WAYS,
}

/** A request as the account's code makes one: `fetch`, narrowed to what it uses. */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
