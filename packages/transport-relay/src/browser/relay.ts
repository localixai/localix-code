/**
 * The page's side of the relay's HTTP and sockets (localixd `docs/link.md`, "A browser"): the
 * log's pages and a ticket, and a socket's frames as they come (its admission is `admit.ts`'s).
 * What needs the account is asked in one of two ways (`Reach`): with a bearer the host holds
 * itself (the app), or through the account's asks of a host that holds none (a page whose
 * session service keeps the token, `session-asks.ts`). Answers are bounded before they are read.
 * A token is held only by the caller, never kept.
 */
import type { Crypto } from '../crypto/port.ts'
import type { Purpose, Ticket } from '../protocol/admission.ts'
import { readTicket, relayAddress } from '../protocol/admission.ts'
import { utf8 } from '../protocol/bytes.ts'
import { objectOf, parsed } from '../protocol/json.ts'
import { timeoutSignal } from './deadline.ts'

/** The most an answer of the relay may hold: 256 entries of 1 KiB, in base64url, and more. */
const MAX_ANSWER_BYTES = 512 * 1024

export class RelayError extends Error {
  constructor(
    readonly status: number,
    detail: string,
    /** For a 429: how long the relay asked to wait, in seconds. */
    readonly retryAfter: number | null = null,
    /** The body held an error's code, as the relay's own refusals do. */
    readonly named = false,
  ) {
    super(`relay ${status}: ${detail}`)
  }
}

/** A ticket as it was given, with the SHA-256 of the token it was asked with: the device's
 *  proof for the ticket's socket is signed over that digest. */
export interface Given {
  readonly ticket: Ticket
  readonly tokenHash: Uint8Array
}

/** What a page asks of its relay that needs the account, where the page holds no token. */
export interface AccountAsks {
  /** `GET /v1/log?after=<after>`: the page's text. */
  readonly log: (after: bigint) => Promise<string>
  /** `POST /v1/ticket` for `purpose`. */
  readonly ticket: (purpose: Purpose) => Promise<Given>
}

/** Where the page reaches its relay, and how it asks what needs the account: with the bearer
 *  it holds, or through its account's asks. */
export type Reach =
  | { readonly relay: string; readonly token: string }
  | { readonly relay: string; readonly account: AccountAsks }

/** An answer's text, refused past the bound; for every answer a page reads. */
async function bounded(answer: Response): Promise<string> {
  const length = Number(answer.headers.get('content-length') ?? 0)
  if (length > MAX_ANSWER_BYTES) throw new RelayError(answer.status, 'an answer past its bound')
  const text = await answer.text()
  if (utf8(text).length > MAX_ANSWER_BYTES)
    throw new RelayError(answer.status, 'an answer past its bound')
  return text
}

/** An error's code as `docs/link.md` gives one: short, lower case, nothing else. */
const ERROR_CODE = /^[a-z][a-z0-9_.-]{0,63}$/

/**
 * What a refusal's body may say in the page's errors and logs: the error's code of
 * `{"error":"<code>"}` and nothing else. A body is the server's words, which may echo the bearer
 * token or a ticket; those never reach a message.
 */
function codeOf(body: string): string | null {
  const code = objectOf(parsed(body))?.['error']
  return typeof code === 'string' && ERROR_CODE.test(code) ? code : null
}

/** An answer's text, or its refusal: the status, the error's code and the wait it asks. */
export async function answered(answer: Response): Promise<string> {
  const text = await bounded(answer)
  if (!answer.ok) {
    const wait = Number(answer.headers.get('retry-after'))
    const code = codeOf(text)
    throw new RelayError(
      answer.status,
      code ?? 'an answer the page does not read',
      Number.isFinite(wait) && wait > 0 ? wait : null,
      code !== null,
    )
  }
  return text
}

/** The relay asked with the bearer the host holds. */
async function asked(
  reach: { readonly relay: string; readonly token: string },
  path: string,
  init: RequestInit = {},
): Promise<string> {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${reach.token}`)
  const signal = init.signal ?? timeoutSignal()
  return answered(
    await fetch(`${relayAddress(reach.relay)}${path}`, {
      ...init,
      headers,
      ...(signal === undefined ? {} : { signal }),
    }),
  )
}

/** `GET /v1/log?after=<after>`: the page's text, for `readPage`. */
export const logPage = (reach: Reach, after: bigint): Promise<string> =>
  'account' in reach ? reach.account.log(after) : asked(reach, `/v1/log?after=${after}`)

/** `POST /v1/ticket` for `purpose`, with the digest its socket's proof is signed over. */
export async function ticket(
  crypto: Pick<Crypto, 'sha256'>,
  reach: Reach,
  purpose: Purpose,
): Promise<Given> {
  if ('account' in reach) return reach.account.ticket(purpose)
  const text = await asked(reach, '/v1/ticket', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(purpose),
  })
  const read = readTicket(text)
  if (!read) throw new RelayError(200, 'not a ticket')
  return { ticket: read, tokenHash: await crypto.sha256(utf8(reach.token)) }
}

/** A socket's frame: text (admission, enrolment) or bytes (a stream's sealed frames). */
export type Heard = string | Uint8Array

/** A stream's frame is bytes: a text one breaks it. */
export function bytesOf(frame: Heard): Uint8Array {
  if (typeof frame === 'string') throw new Error('a text frame on a stream')
  return frame
}

/** A socket's frames as they come, and how it ended. */
export interface Frames {
  readonly socket: WebSocket
  /** The next frame, or null once the socket closed. */
  readonly next: () => Promise<Heard | null>
  /** The close code, once closed. */
  readonly closed: () => number | null
  /** The close's reason: a few plain words of the relay's or the machine's, or empty. */
  readonly reason: () => string
}

/** The most of a close's reason that is kept: longer than any either side gives. */
const REASON_CHARS = 64

/** A close's reason as the page's log may hold it: short, letters and spaces, nothing else. */
const plainReason = (reason: string): string =>
  /^[a-z][a-z0-9 _-]*$/i.test(reason) ? reason.slice(0, REASON_CHARS) : ''

/**
 * The most a socket's frames not taken yet may hold, in bytes: two of the largest frame a stream
 * carries (32 MiB). A browser cannot slow the sender, so a reader that falls this far behind ends
 * the socket itself, as a drop: the page connects again and catches up from its cursor.
 */
const MAX_HELD_BYTES = 64 * 1024 * 1024
/** The close a reader too far behind gives its own socket; read as a drop, tried again. */
export const BEHIND_CODE = 4429

export function framesOf(socket: WebSocket, most = MAX_HELD_BYTES): Frames {
  socket.binaryType = 'arraybuffer'
  const heard: Heard[] = []
  const waiting: ((frame: Heard | null) => void)[] = []
  let code: number | null = null
  let reason = ''
  let held = 0
  socket.addEventListener('message', (event: MessageEvent) => {
    if (code !== null) return
    const data: unknown = event.data
    const frame =
      typeof data === 'string' ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null
    if (frame === null) return socket.close(4400, 'unknown frame')
    const taker = waiting.shift()
    if (taker) return taker(frame)
    held += frame.length
    if (held > most) {
      // Ended here: what is held is dropped, and nothing more is taken before the close lands.
      heard.length = 0
      held = 0
      code = BEHIND_CODE
      return socket.close(BEHIND_CODE, 'the reader fell too far behind')
    }
    heard.push(frame)
  })
  socket.addEventListener('close', (event: CloseEvent) => {
    code ??= event.code
    reason = plainReason(event.reason ?? '')
    for (const taker of waiting.splice(0)) taker(null)
  })
  return {
    socket,
    next: () => {
      const frame = heard.shift()
      if (frame !== undefined) {
        held -= frame.length
        return Promise.resolve(frame)
      }
      if (code !== null) return Promise.resolve(null)
      return new Promise((done) => waiting.push(done))
    },
    closed: () => code,
    reason: () => reason,
  }
}
