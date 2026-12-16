/**
 * The Web's sign-in through Localix Code's session service, as values (the server's
 * `docs/SESSION.md`, "Signing in" and "What the page asks"): the address Sign In leaves for, with
 * the page's own path to come back to; the answer read back once from `?signin=`, against the
 * codes the contract names; and who is signed in, read from `GET /auth/session` at the edge,
 * refused whole when it is not the stated shape. Pure: no request is made here.
 */
import type { Way } from './account-config.ts'
import { FORGED } from './sign-in.ts'
import type { Profile } from './profile.ts'

/** The longest return path the service takes. */
const RETURN_MOST = 2048

/** Whether a return path holds what the service refuses: a backslash, whitespace or a
 *  control character. */
function unsafe(path: string): boolean {
  if (path.includes('\\') || /\s/.test(path)) return true
  for (let at = 0; at < path.length; at += 1) {
    const code = path.charCodeAt(at)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/** The query key the service's answer comes back by. */
const SIGNIN = 'signin'

/**
 * The page's own path to come back to after a sign-in: its path and query, the last answer taken
 * out, never another origin's or one the service would refuse (`//…`, too long, a backslash,
 * whitespace, a control character); such a one is `fallback`, the page's own folder.
 */
export function ownReturn(href: string, fallback: string): string {
  const url = new URL(href)
  url.searchParams.delete(SIGNIN)
  const path = `${url.pathname}${url.search}`
  const fine =
    path.startsWith('/') &&
    !path.startsWith('//') &&
    new TextEncoder().encode(path).length <= RETURN_MOST &&
    !unsafe(path)
  return fine ? path : fallback
}

/** The address Sign In leaves for: the service's `signin` under `base`, by `way` when given,
 *  quiet when asked, back to `back`. */
export function signInAddress(
  base: string,
  back: string,
  how: { readonly way?: Way | undefined; readonly quiet?: boolean },
): string {
  const query = new URLSearchParams()
  if (how.way !== undefined) query.set('provider', how.way)
  if (how.quiet === true) query.set('quiet', '1')
  query.set('return', back)
  return `${base}/signin?${query.toString()}`
}

/** The answers the contract names; any other is read as the sign-in failing. `forged` is the
 *  gate's own word for an answer not of this sign-in. */
const ANSWERS: Readonly<Record<string, string>> = {
  forged: FORGED,
  failed: 'failed',
  error: 'error',
  access_denied: 'access_denied',
  login_required: 'login_required',
  interaction_required: 'interaction_required',
  consent_required: 'consent_required',
  account_selection_required: 'account_selection_required',
}

/** Whether an address carries the service's answer to a sign-in. */
export const carriesSignIn = (href: string): boolean => new URL(href).searchParams.has(SIGNIN)

/** Why the sign-in the address `href` answers did not go; null when it carries no answer. */
export function signInAnswer(href: string): string | null {
  const said = new URL(href).searchParams.get(SIGNIN)
  if (said === null) return null
  return Object.hasOwn(ANSWERS, said) ? (ANSWERS[said] ?? 'error') : 'error'
}

/** The page's address with the answer taken out, to show and keep in history. */
export function withoutSignIn(href: string): string {
  const url = new URL(href)
  url.searchParams.delete(SIGNIN)
  return url.toString()
}

/** Who is signed in, as the service says it. */
export type SessionAnswer =
  | { readonly signedIn: false }
  | {
      readonly signedIn: true
      readonly issuer: string
      readonly sub: string
      readonly relay: string
      readonly client: string
      readonly profile: Profile
    }

type Fields = Readonly<Record<string, unknown>>

const objectOf = (value: unknown): Fields | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : null

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

/** A profile field: a string or null, nothing else; `undefined` when it is neither. */
const fieldOf = (value: unknown): string | null | undefined =>
  value === null ? null : typeof value === 'string' ? value : undefined

/** The hosts plain `http://` is taken for: this computer's own, as the relay's configuration
 *  has it. */
const LOOPBACK: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

/** An address the relay may be at: `https://`, or `http://` on a loopback host alone (a stand
 *  on this computer). */
function relayOf(value: unknown): string | null {
  const text = textOf(value)
  if (text === null || !URL.canParse(text)) return null
  const { protocol, hostname } = new URL(text)
  const fine = protocol === 'https:' || (protocol === 'http:' && LOOPBACK.has(hostname))
  return fine ? text : null
}

function profileOf(value: unknown): Profile | null {
  const fields = objectOf(value)
  if (fields === null) return null
  const [name, email, login, picture] = ['name', 'email', 'login', 'picture'].map((key) =>
    fieldOf(fields[key]),
  )
  if ([name, email, login, picture].includes(undefined)) return null
  // The service sends only an `https://` picture; the page holds it to that again.
  const shown = picture?.startsWith('https://') === true ? picture : null
  return { name: name ?? null, email: email ?? null, login: login ?? null, picture: shown }
}

/** The answer of `GET /auth/session`, or null when it is not the stated shape. */
export function readSession(text: string): SessionAnswer | null {
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch {
    return null
  }
  const fields = objectOf(read)
  if (fields?.['signedIn'] === false) return { signedIn: false }
  if (fields?.['signedIn'] !== true) return null
  const account = objectOf(fields['account'])
  const issuer = textOf(account?.['issuer'])
  const sub = textOf(account?.['sub'])
  const relay = relayOf(fields['relay'])
  const client = textOf(fields['client'])
  const profile = profileOf(fields['profile'])
  if (issuer === null || sub === null || relay === null || client === null || profile === null)
    return null
  return { signedIn: true, issuer, sub, relay, client, profile }
}
