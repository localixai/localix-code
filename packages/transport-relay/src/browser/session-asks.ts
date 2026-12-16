/**
 * What a page asks of its relay through Localix Code's session service, which holds the
 * account's token so the page holds none (the server's `docs/SESSION.md`, "What the page asks"):
 * the trust log's pages and a ticket for one socket, same-origin, the session's cookie carried
 * by the browser. A change is marked as the page's own (`X-Localix-Code: 1`), which no cross-site
 * form can add. A ticket comes with the digest of the token it was asked with: the device's proof
 * is signed over it, as the relay's contract has it. A refusal is read as the relay's are: its
 * status and its code alone, the answer bounded before it is read.
 */
import type { Purpose } from '../protocol/admission.ts'
import { readTicket } from '../protocol/admission.ts'
import { unbase64url } from '../protocol/bytes.ts'
import type { AccountAsks, Given } from './relay.ts'
import { RelayError, answered } from './relay.ts'

export interface SessionDeps {
  readonly fetch: typeof fetch
  /** Where the service answers under the page's origin: `/auth`, `/code/auth` on a stand. */
  readonly base: string
}

/** The header that marks a change as the page's own. */
const OWN: Readonly<Record<string, string>> = { 'x-localix-code': '1' }

const DIGEST_BYTES = 32

/** A ticket answer of the service: the relay's ticket, its lifetime, and the token's digest. */
function readGiven(text: string): Given | null {
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof read !== 'object' || read === null) return null
  const fields = read as Readonly<Record<string, unknown>>
  const digest =
    typeof fields['tokenDigest'] === 'string' ? unbase64url(fields['tokenDigest']) : null
  // The relay's own reader holds the ticket to its form: 32 bytes and a whole lifetime.
  const ticket = readTicket(
    JSON.stringify({ ticket: fields['ticket'], expires_in: fields['expiresIn'] }),
  )
  return ticket !== null && digest?.length === DIGEST_BYTES ? { ticket, tokenHash: digest } : null
}

export function sessionAsks(deps: SessionDeps): AccountAsks {
  const get = (path: string): Promise<string> =>
    deps
      .fetch(`${deps.base}${path}`, { credentials: 'same-origin', cache: 'no-store' })
      .then(answered)
  const post = (path: string, body: unknown): Promise<string> =>
    deps
      .fetch(`${deps.base}${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { ...OWN, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      .then(answered)
  return {
    log: (after) => get(`/log?after=${after}`),
    ticket: async (purpose: Purpose) => {
      const given = readGiven(await post('/ticket', purpose))
      if (given === null) throw new RelayError(200, 'not a ticket')
      return given
    },
  }
}
