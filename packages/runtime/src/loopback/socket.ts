/**
 * The way to localixd on a loopback port, as the SDK's `Transport`, for a host that is a page (the
 * phone's WebView, the browser's side panel). A page cannot set `Authorization` on a WebSocket, so
 * the device token is traded for a one-use ticket first (`POST /ticket`), and the socket is opened
 * with `?ticket=` within its 30 seconds. One JSON-RPC message is one text frame each way. The
 * daemon lets the page in only when its origin is in `[listen] allowed_origins` of `daemon.toml`;
 * a page refused so sees no answer at all (the refusal carries no CORS headers), so the words for
 * "nothing answered" name both causes.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

/** Where a daemon listens on this machine, and the token that names this device to it. */
export interface Loopback {
  readonly port: number
  readonly token: string
}

/** What a socket says as it goes: open, a frame's data, closed with its code and reason. */
export interface SocketEvents {
  readonly open: () => void
  readonly message: (data: unknown) => void
  readonly close: (code: number, reason: string) => void
}

/** The part of the WebView's `WebSocket` this transport uses; a test passes a fake. */
interface SocketLike {
  send(text: string): void
  close(code: number, reason: string): void
}

/** What the transport needs of the page: an HTTP request, and a socket made for a URL. */
export interface Net {
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>
  readonly socket: (url: string, events: SocketEvents) => SocketLike
}

/** How a socket ended: whether it was closed on purpose, and the words for the person. */
export interface SocketEnd {
  readonly clean: boolean
  readonly words: string
}

/** A WebSocket's normal closure: either side meant to end it. */
const NORMAL = 1000
/** Bound on acquiring a loopback ticket or opening its WebSocket so sleep never hangs it. */
const CONNECT_TIMEOUT_MS = 10_000

const base = (settings: Loopback): string => `127.0.0.1:${settings.port}`

/**
 * Why no ticket was had, so a host can point at the part of its setup to look at: nothing
 * answered (no daemon on the port, or this page's origin not let in), the token not taken, this
 * client refused, or the daemon answering something else.
 */
export const TICKET_PROBLEMS = ['silent', 'token', 'refused', 'answered'] as const
export type TicketProblem = (typeof TICKET_PROBLEMS)[number]

/** A ticket not had: why, and the words for the person. */
export class TicketError extends Error {
  readonly problem: TicketProblem

  constructor(problem: TicketProblem, words: string) {
    super(words)
    this.name = 'TicketError'
    this.problem = problem
  }
}

const PROBLEM_OF_STATUS: Readonly<Record<number, TicketProblem>> = { 401: 'token', 403: 'refused' }

/** The words for an HTTP refusal of `POST /ticket`, from the status the daemon documents. */
function refusal(settings: Loopback, status: number, said: string): string {
  const why = said.trim() || `HTTP ${status}`
  if (status === 401) return `localixd on ${base(settings)} did not take the token: ${why}.`
  if (status === 403) return `localixd on ${base(settings)} refused this client: ${why}.`
  return `localixd on ${base(settings)} answered ${status}: ${why}.`
}

const silent = (settings: Loopback, origin: string): string =>
  `Nothing answered on ${base(settings)}. Check that localixd serve is running with ` +
  `[listen] tcp = "${base(settings)}", and that allowed_origins lists "${origin}".`

/** Trades the device token for a ticket; rejects with words a person can act on. */
export async function ticketFor(settings: Loopback, net: Net, origin: string): Promise<string> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), CONNECT_TIMEOUT_MS)
  let response: Response
  try {
    response = await net.fetch(`http://${base(settings)}/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}` },
      cache: 'no-store',
      signal: stop.signal,
    })
  } catch {
    throw new TicketError('silent', silent(settings, origin))
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok)
    throw new TicketError(
      PROBLEM_OF_STATUS[response.status] ?? 'answered',
      refusal(settings, response.status, await response.text()),
    )
  let body: { readonly ticket?: unknown }
  try {
    body = (await response.json()) as { readonly ticket?: unknown }
  } catch {
    throw new TicketError('answered', `localixd on ${base(settings)} answered invalid JSON.`)
  }
  if (typeof body.ticket !== 'string' || body.ticket === '')
    throw new TicketError('answered', `localixd on ${base(settings)} answered no ticket.`)
  return body.ticket
}

/** A socket that is open as the SDK's transport; what arrives before `start` waits for it. */
function transportOf(socket: SocketLike): {
  readonly transport: Transport
  readonly ended: (end: SocketEnd) => void
  readonly arrived: (text: string) => void
} {
  let listener: TransportListener | null = null
  const early: string[] = []
  let over: SocketEnd | null = null
  const finish = (end: SocketEnd): void => {
    if (over !== null) return
    over = end
    listener?.end(end)
  }
  return {
    transport: {
      send: (text) => {
        if (over === null) socket.send(text)
      },
      start: (heard) => {
        listener = heard
        for (const text of early.splice(0)) heard.message(text)
        if (over !== null) heard.end(over)
      },
      // End the transport immediately rather than waiting on a TCP close handshake that may never
      // return on a half-open socket after sleep or network loss.
      close: () => {
        finish({ clean: true, words: 'closed by the app' })
        try {
          socket.close(NORMAL, 'closed by the app')
        } catch {
          // The underlying socket may already be closing or closed.
        }
      },
    },
    ended: finish,
    arrived: (text) => (listener === null ? early.push(text) : listener.message(text)),
  }
}

/** Opens `ws://127.0.0.1:<port>/acp?ticket=…`; settles once the socket is open or refused. */
function openSocket(settings: Loopback, ticket: string, net: Net): Promise<Transport> {
  const url = `ws://${base(settings)}/acp?ticket=${encodeURIComponent(ticket)}`
  return new Promise((resolve, reject) => {
    let open = false
    let settled = false
    // The socket's events reach the transport made over it, which exists once it is made.
    const late: { made: ReturnType<typeof transportOf> | null } = { made: null }
    const socket = net.socket(url, {
      open: () => {
        if (settled) {
          try {
            socket.close(NORMAL, 'timed out')
          } catch {
            // Already closing.
          }
          return
        }
        settled = true
        open = true
        clearTimeout(timer)
        if (late.made !== null) resolve(late.made.transport)
      },
      message: (data) => {
        // The daemon sends text frames only; anything else is no message of the protocol.
        if (typeof data === 'string') late.made?.arrived(data)
      },
      close: (code, reason) => {
        clearTimeout(timer)
        const words = reason || `the socket closed (${code})`
        if (open) late.made?.ended({ clean: code === NORMAL, words })
        else if (!settled) {
          settled = true
          reject(new Error(`localixd on ${base(settings)} did not open the chat: ${words}.`))
        }
      },
    })
    late.made = transportOf(socket)
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        socket.close(NORMAL, 'timed out')
      } catch {
        // Already closing.
      }
      reject(new Error(`localixd on ${base(settings)} did not answer in time.`))
    }, CONNECT_TIMEOUT_MS)
  })
}

/** The whole way in: a ticket, then the socket. */
export async function connectDaemon(
  settings: Loopback,
  net: Net,
  origin: string,
): Promise<Transport> {
  return openSocket(settings, await ticketFor(settings, net, origin), net)
}

/** The page's own `fetch` and `WebSocket`: what a host that is a page passes as its `Net`. */
export const pageNet: Net = {
  fetch: (url, init) => fetch(url, init),
  socket: (url, events) => {
    const socket = new WebSocket(url)
    socket.addEventListener('open', () => events.open())
    socket.addEventListener('message', (event: MessageEvent) => events.message(event.data))
    // An error is always followed by a close, which says what happened.
    socket.addEventListener('close', (event) => events.close(event.code, event.reason))
    return socket
  },
}
