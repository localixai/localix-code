/**
 * What a page asks of its account through Localix Code's session service, which holds the
 * account's token so the page holds none (the server's `docs/SESSION.md`, "What the page asks"):
 * who is signed in, the account's computers (watched, and one taken off the list), the trust
 * log's pages, a ticket for one socket, the deadline of its sockets moved (`keep`) and the sign-out; same-origin, the session's cookie
 * carried by the browser. A change is marked as the page's own (`X-Localix-Code: 1`), which no
 * cross-site form can add. A ticket comes with the digest of the token it was asked with: the
 * device's proof is signed over it, as the relay's contract has it. A refusal is read as the
 * relay's are: its status and its code alone, the answer bounded before it is read. Nothing of an
 * answer (a ticket, a digest) is kept or logged here.
 */
import type { Purpose } from '../protocol/admission.ts'
import { readTicket } from '../protocol/admission.ts'
import { unbase64url } from '../protocol/bytes.ts'
import type { Seen } from './computers-seen.ts'
import { seenOf, watchQuery } from './computers-seen.ts'
import type { AccountAsks, Given } from './relay.ts'
import { RelayError, answered } from './relay.ts'

export interface SessionDeps {
  readonly fetch: typeof fetch
  /** Where the service answers under the page's origin: `/auth`, `/code/auth` on a stand. */
  readonly base: string
  /** Hears the deadline (unix seconds) each ticket's sockets end at, unless kept. */
  readonly told?: (deadline: number) => void
}

/** The asks of a page whose session service holds its account: the transport's, and the rest
 *  the page's account needs. Each text is the answer as it came, for the caller to read. */
export interface SessionAsks extends AccountAsks {
  /** `GET /auth/session`: who is signed in, as its text. */
  readonly session: () => Promise<string>
  /** `GET /auth/computers`: the account's computers, on their link or away, as its text. */
  readonly computers: () => Promise<string>
  /** `GET /auth/computers[?wait=<revision>]`: the computers read now with their revision, or held
   *  until they change from `wait`; cancelled by `signal`. */
  readonly seen: (wait: string | null, signal: AbortSignal) => Promise<Seen>
  /** `DELETE /auth/computers/<device>`: the computer off the account's list, or `linked` while it
   *  holds its link (turned off or signed out there first). */
  readonly forget: (device: string) => Promise<'removed' | 'linked'>
  /** `POST /auth/keep` for the page's own `device`: the new deadline, in unix seconds. */
  readonly keep: (device: string) => Promise<number>
  /** `POST /auth/signout`: the session ended at the service and its grant at the issuer. */
  readonly signOut: () => Promise<void>
}

/** The header that marks a change as the page's own. */
const OWN: Readonly<Record<string, string>> = { 'x-localix-code': '1' }

const DIGEST_BYTES = 32

/** An answer's fields, or null when it is not a JSON object. */
function fieldsOf(text: string): Readonly<Record<string, unknown>> | null {
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch {
    return null
  }
  return typeof read === 'object' && read !== null && !Array.isArray(read)
    ? (read as Readonly<Record<string, unknown>>)
    : null
}

/** A deadline as the service says one: whole unix seconds above zero. */
const deadlineOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null

/** A ticket answer of the service: the relay's ticket, its lifetime, the token's digest, and
 *  the deadline its socket ends at. */
function readGiven(text: string): { readonly given: Given; readonly deadline: number } | null {
  const fields = fieldsOf(text)
  if (fields === null) return null
  const digest =
    typeof fields['tokenDigest'] === 'string' ? unbase64url(fields['tokenDigest']) : null
  // The relay's own reader holds the ticket to its form: 32 bytes and a whole lifetime.
  const ticket = readTicket(
    JSON.stringify({ ticket: fields['ticket'], expires_in: fields['expiresIn'] }),
  )
  const deadline = deadlineOf(fields['deadline'])
  return ticket !== null && digest?.length === DIGEST_BYTES && deadline !== null
    ? { given: { ticket, tokenHash: digest }, deadline }
    : null
}

/** Maximum wait for short session-service HTTP calls so a frozen mobile tab fetch cannot hang. */
const HTTP_TIMEOUT_MS = 10_000
/** Maximum wait for a long-poll computers watch (`?wait=`), slightly past the server's own hold. */
const WATCH_TIMEOUT_MS = 75_000

const timeoutSignal = (): AbortSignal | undefined =>
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
    : undefined

/** Combines a caller's `AbortSignal` with a wall-clock deadline without requiring `AbortSignal.any`. */
function combineSignal(
  signal: AbortSignal,
  timeoutMs: number,
): { readonly signal: AbortSignal; readonly clear: () => void } {
  const controller = new AbortController()
  const onAbort = (): void => controller.abort(signal.reason)
  if (signal.aborted) {
    controller.abort(signal.reason)
    return { signal: controller.signal, clear: () => undefined }
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('timed out')), timeoutMs)
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    },
  }
}

const withTimeout = (init: RequestInit): RequestInit => {
  const signal = timeoutSignal()
  return signal === undefined ? init : { ...init, signal }
}

export function sessionAsks(deps: SessionDeps): SessionAsks {
  const get = (path: string): Promise<string> =>
    deps
      .fetch(`${deps.base}${path}`, withTimeout({ credentials: 'same-origin', cache: 'no-store' }))
      .then(answered)
  const post = (path: string, body?: unknown): Promise<string> =>
    deps
      .fetch(
        `${deps.base}${path}`,
        withTimeout({
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { ...OWN, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      .then(answered)
  const remove = (path: string): Promise<string> =>
    deps
      .fetch(
        `${deps.base}${path}`,
        withTimeout({
          method: 'DELETE',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { ...OWN },
        }),
      )
      .then(answered)
  return {
    log: (after) => get(`/log?after=${after}`),
    ticket: async (purpose: Purpose) => {
      const read = readGiven(await post('/ticket', purpose))
      if (read === null) throw new RelayError(200, 'not a ticket')
      deps.told?.(read.deadline)
      return read.given
    },
    session: () => get('/session'),
    computers: () => get('/computers'),
    seen: async (wait, signal) => {
      const bound = combineSignal(signal, wait === null ? HTTP_TIMEOUT_MS : WATCH_TIMEOUT_MS)
      try {
        return seenOf(
          await deps.fetch(`${deps.base}/computers${watchQuery(wait)}`, {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: bound.signal,
          }),
          wait,
        )
      } finally {
        bound.clear()
      }
    },
    forget: (device) =>
      remove(`/computers/${device}`).then(
        () => 'removed' as const,
        (error: unknown) => {
          if (error instanceof RelayError && error.status === 409) return 'linked' as const
          throw error
        },
      ),
    keep: async (device) => {
      const deadline = deadlineOf(fieldsOf(await post('/keep', { device }))?.['deadline'])
      if (deadline === null) throw new RelayError(200, 'not a deadline')
      return deadline
    },
    signOut: () => post('/signout').then(() => undefined),
  }
}
