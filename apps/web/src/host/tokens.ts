/**
 * The token endpoint's answers as the Web reads them (RFC 6749 5.1, 5.2; localix-platform
 * `docs/CONTRACT.md` section 5), parsed at the edge: the access token, the rotated refresh token
 * and the lifetime, or the error's code; the access token's subject and end read from its
 * payload (the relay checks its signature, the page only needs whose it is and when it ends);
 * and the moment to refresh, before the end. Pure.
 */

/** A token answer the page can use. */
interface TokenSet {
  readonly access: string
  /** The refresh token this answer rotated to; absent when the issuer kept the last one. */
  readonly refresh: string | null
  /** Seconds the access token lives from the answer. */
  readonly expiresIn: number
}

/**
 * A token request's outcome: tokens, the issuer's refusal by its error code, or (null) an answer
 * that cannot be read, which says nothing of the session.
 */
export type TokenAnswer = { readonly tokens: TokenSet } | { readonly refused: string } | null

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

/** The answer of a token request with `status` and body `text`. */
export function readTokenAnswer(status: number, text: string): TokenAnswer {
  const fields = record(parsed(text))
  if (fields === null) return null
  const error = fields['error']
  if (status !== 200)
    return typeof error === 'string' && /^[a-z_]{1,64}$/.test(error) ? { refused: error } : null
  const access = fields['access_token']
  const refresh = fields['refresh_token']
  const expiresIn = fields['expires_in']
  const fine =
    typeof access === 'string' &&
    access !== '' &&
    (refresh === undefined || typeof refresh === 'string') &&
    typeof expiresIn === 'number' &&
    Number.isInteger(expiresIn) &&
    expiresIn > 0
  return fine ? { tokens: { access, refresh: refresh ?? null, expiresIn } } : null
}

/** Whose an access token is and when it ends, from its payload. */
export interface Claims {
  readonly sub: string
  /** Unix seconds. */
  readonly exp: number
}

/** The claims of a JWT's payload, or null when it is not one. */
export function claimsOf(jwt: string): Claims | null {
  const payload = jwt.split('.')[1]
  if (payload === undefined || !/^[A-Za-z0-9_-]+$/.test(payload)) return null
  let text: string
  try {
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'))
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(binary, (char) => char.charCodeAt(0)),
    )
  } catch {
    return null
  }
  const fields = record(parsed(text))
  const sub = fields?.['sub']
  const exp = fields?.['exp']
  return typeof sub === 'string' && sub !== '' && typeof exp === 'number' ? { sub, exp } : null
}

/** The most before its end a token is refreshed. */
const AHEAD_MS = 60_000

/**
 * When to refresh a token that lives `expiresIn` seconds from `now` (ms): a minute before its
 * end, or at four fifths of a shorter life, so a refresh that is slow still lands in time.
 */
export function refreshAt(now: number, expiresIn: number): number {
  const life = expiresIn * 1000
  return now + Math.max(life - AHEAD_MS, Math.floor((life * 4) / 5))
}
