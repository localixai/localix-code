/**
 * Where the account lives, in one place: the account service that signs the person in (the
 * issuer), the relay that reaches the account's machines, and the app's own client there
 * (`localix-web`, a page client: public, PKCE, answered cross-origin from its redirect URIs'
 * origins; localix-platform `docs/CONTRACT.md` sections 1 and 11), for the app, which holds its
 * own tokens: the relay is the access token's audience (`resource`), so a token it holds is the
 * relay's alone. The Web in a browser holds none: it asks Localix Code's session service, under
 * its own origin (`serviceBase`; the server's `docs/SESSION.md`).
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
  /** Localix Code's page of this account, no slash at its end: where a person opens their
   *  computers from another device (Open on Your Phone…'s address and QR code). */
  readonly page: string
}

/** The Web's client id, the same at every issuer. */
const WEB_CLIENT = 'localix-web'

/** The platform run on this computer (localix-platform `scripts/local up`). */
export const LOCAL_STACK: AccountConfig = {
  issuer: 'http://localhost:8787',
  relay: 'http://localhost:8787/relay',
  clientId: WEB_CLIENT,
  ways: WAYS,
  page: 'http://localhost:8787/code',
}

/** The lab's platform, id.localix.ai: the account every build signs in to by default. */
export const PLATFORM: AccountConfig = {
  issuer: 'https://id.localix.ai',
  relay: 'https://code.localix.ai/relay',
  clientId: WEB_CLIENT,
  ways: WAYS,
  page: 'https://code.localix.ai',
}

/** A request as the account's code makes one: `fetch`, narrowed to what it uses. */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/**
 * Where Localix Code's session service answers for a page served from `page` (its origin and
 * folder, as `pageAddress` gives it from the page's base): `/auth` under the folder the page is
 * served from, so `/auth` at code.localix.ai and `/code/auth` on the local stand, which serves
 * the page under `/code/` and passes that path to the service whole.
 */
export const serviceBase = (page: string): string =>
  `${new URL(page).pathname.replace(/\/+$/, '')}/auth`
