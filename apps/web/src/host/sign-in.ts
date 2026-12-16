/**
 * The Web's sign-in by the authorization code flow with PKCE (RFC 7636, `S256`), as the page
 * client `localix-web`: the request's `state`, `nonce` and verifier made, the address to send the
 * person to, and the answer read back at the page's own origin, its `state` checked. The token
 * requests themselves are `session.ts`'s. Pure: randomness and the digest come in.
 */
import type { AccountConfig, Way } from './account-config.ts'

/** What a started sign-in keeps until the issuer sends the person back. */
export interface Pending {
  readonly state: string
  readonly verifier: string
  /** Where the issuer sends the person back: the page's own origin, `/`. */
  readonly redirect: string
}

/** What the page's platform gives the sign-in: random bytes and SHA-256. */
export interface Entropy {
  readonly random: (bytes: number) => Uint8Array
  readonly sha256: (data: Uint8Array) => Promise<Uint8Array>
}

/** Bytes in base64url without padding. */
function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/** The redirect URI of a page at `origin`: its root, as the client registers it. */
const redirectOf = (origin: string): string => `${origin}/`

/**
 * Where a page in a browser is served from, the issuer's answer coming back to it: its origin and
 * folder, with no trailing slash and no query (`http://localhost:8787/code` for the page at
 * `/code/`, as the platform serves the Web; the origin alone for one at the root).
 */
export const pageAddress = (href: string): string => new URL('.', href).href.replace(/\/$/, '')

/**
 * A new sign-in: what to keep, and the authorization request's address. The verifier is 32
 * random bytes (43 characters, RFC 7636 4.1); the challenge its SHA-256. A `way` names the
 * upstream (`provider`), so a person signed out goes straight to it; none shows the issuer's
 * own choice. `quiet` asks the issuer to answer without showing anything (`prompt=none`, OpenID
 * Connect Core 3.1.2.1): a code when the browser is signed in to the account, else
 * `login_required`, the page back at once either way.
 */
export async function startSignIn(
  config: AccountConfig,
  origin: string,
  entropy: Entropy,
  how: { readonly way?: Way | undefined; readonly quiet?: boolean } = {},
): Promise<{ readonly pending: Pending; readonly address: string }> {
  const verifier = base64url(entropy.random(32))
  const state = base64url(entropy.random(16))
  const challenge = base64url(await entropy.sha256(new TextEncoder().encode(verifier)))
  const redirect = redirectOf(origin)
  const url = new URL(`${config.issuer}/oauth/authorize`)
  const params = {
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: redirect,
    // Who signed in (the name, the email, the picture) for the side, asked of UserInfo once.
    scope: 'openid email profile',
    state,
    nonce: base64url(entropy.random(16)),
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  if (how.way !== undefined) url.searchParams.set('provider', how.way)
  if (how.quiet === true) url.searchParams.set('prompt', 'none')
  return { pending: { state, verifier, redirect }, address: url.toString() }
}

/** Whether an address carries the issuer's answer: a code or an error in its query. */
export const carriesAnswer = (href: string): boolean =>
  /[?&](code|error)=/.test(new URL(href).search)

/** What came back to the page: a code, a refusal said in a few words, or (null) nothing. */
export type Returned = { readonly code: string } | { readonly refused: string } | null

/** An answer whose `state` is not the sign-in's own, or that carries nothing to use. */
export const FORGED = 'the answer is not for this sign-in'

/**
 * The issuer's answer in the page's address `href`, for the sign-in `pending` started: a code
 * only when its `state` is the one sent (RFC 6749 10.12); an error the issuer gave, said by its
 * code alone; nothing when the address carries no answer.
 */
export function readReturn(href: string, pending: Pending | null): Returned {
  const params = new URL(href).searchParams
  const code = params.get('code')
  const error = params.get('error')
  if (code === null && error === null) return null
  if (pending === null || params.get('state') !== pending.state) return { refused: FORGED }
  if (error !== null) return { refused: /^[a-z_]{1,64}$/.test(error) ? error : 'error' }
  return code === null || code === '' ? { refused: FORGED } : { code }
}

/** The page's address with the issuer's answer taken out, to show and keep in history. */
export function withoutReturn(href: string): string {
  const url = new URL(href)
  for (const name of ['code', 'state', 'error', 'error_description', 'iss'])
    url.searchParams.delete(name)
  return url.toString()
}
