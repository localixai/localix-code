/**
 * The page's side of the relay's HTTP and sockets (localixd `docs/link.md`, "A browser"): the
 * log's pages and a ticket asked with the bearer, and a socket's frames as they come (its
 * admission is `admit.ts`'s). Answers are bounded before they are read. The token is held only
 * by the caller, never kept.
 */
import type { Purpose, Ticket } from '../protocol/admission.ts'
import { readTicket, relayAddress } from '../protocol/admission.ts'
import { utf8 } from '../protocol/bytes.ts'

/** The most an answer of the relay may hold: 256 entries of 1 KiB, in base64url, and more. */
const MAX_ANSWER_BYTES = 512 * 1024

export class RelayError extends Error {
  constructor(
    readonly status: number,
    detail: string,
    /** For a 429: how long the relay asked to wait, in seconds. */
    readonly retryAfter: number | null = null,
  ) {
    super(`relay ${status}: ${detail}`)
  }
}

/** Where the page reaches its relay, and the bearer it does so with. */
export interface Reach {
  readonly relay: string
  readonly token: string
}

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
function codeOf(body: string): string {
  try {
    const read: unknown = JSON.parse(body)
    const code =
      typeof read === 'object' && read !== null ? (read as { error?: unknown }).error : null
    if (typeof code === 'string' && ERROR_CODE.test(code)) return code
  } catch {
    // Not JSON: nothing of it is said.
  }
  return 'an answer the page does not read'
}

async function asked(reach: Reach, path: string, init: RequestInit = {}): Promise<string> {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${reach.token}`)
  const answer = await fetch(`${relayAddress(reach.relay)}${path}`, { ...init, headers })
  const text = await bounded(answer)
  if (!answer.ok) {
    const wait = Number(answer.headers.get('retry-after'))
    throw new RelayError(
      answer.status,
      codeOf(text),
      Number.isFinite(wait) && wait > 0 ? wait : null,
    )
  }
  return text
}

/** `GET /v1/log?after=<after>`: the page's text, for `readPage`. */
export const logPage = (reach: Reach, after: bigint): Promise<string> =>
  asked(reach, `/v1/log?after=${after}`)

/** `POST /v1/ticket` for `purpose`. */
export async function ticket(reach: Reach, purpose: Purpose): Promise<Ticket> {
  const text = await asked(reach, '/v1/ticket', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(purpose),
  })
  const read = readTicket(text)
  if (!read) throw new RelayError(200, 'not a ticket')
  return read
}

/** A socket's text frames as they come, and how it ended. */
/** A socket's frame: text (admission, enrolment) or bytes (a stream's sealed frames). */
export type Heard = string | Uint8Array

/** A socket's frames as they come, and how it ended. */
export interface Frames {
  readonly socket: WebSocket
  /** The next frame, or null once the socket closed. */
  readonly next: () => Promise<Heard | null>
  /** The close code, once closed. */
  readonly closed: () => number | null
}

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
    code = event.code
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
  }
}
