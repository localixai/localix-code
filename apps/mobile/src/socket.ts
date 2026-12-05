/**
 * The way to localixd on this phone: its loopback port, as the SDK's `Transport`. A page cannot
 * set `Authorization` on a WebSocket, so the device token is traded for a one-use ticket first
 * (`POST /ticket`), and the socket is opened with `?ticket=` within its 30 seconds. One JSON-RPC
 * message is one text frame each way. The daemon lets the page in only when its origin is in
 * `[listen] allowed_origins` of `daemon.toml`; a page refused so sees no answer at all (the
 * refusal carries no CORS headers), so the words for "nothing answered" name both causes.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import type { Settings } from './settings.ts'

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

const base = (settings: Settings): string => `127.0.0.1:${settings.port}`

/** The words for an HTTP refusal of `POST /ticket`, from the status the daemon documents. */
function refusal(settings: Settings, status: number, said: string): string {
  const why = said.trim() || `HTTP ${status}`
  if (status === 401) return `localixd on ${base(settings)} did not take the token: ${why}.`
  if (status === 403) return `localixd on ${base(settings)} refused this phone: ${why}.`
  return `localixd on ${base(settings)} answered ${status}: ${why}.`
}

const silent = (settings: Settings, origin: string): string =>
  `Nothing answered on ${base(settings)}. Check that localixd serve is running with ` +
  `[listen] tcp = "${base(settings)}", and that allowed_origins lists "${origin}".`

/** Trades the device token for a ticket; rejects with words a person can act on. */
export async function ticketFor(settings: Settings, net: Net, origin: string): Promise<string> {
  let response: Response
  try {
    response = await net.fetch(`http://${base(settings)}/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}` },
      cache: 'no-store',
    })
  } catch {
    throw new Error(silent(settings, origin))
  }
  if (!response.ok) throw new Error(refusal(settings, response.status, await response.text()))
  const body = (await response.json()) as { readonly ticket?: unknown }
  if (typeof body.ticket !== 'string' || body.ticket === '')
    throw new Error(`localixd on ${base(settings)} answered no ticket.`)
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
      close: () => socket.close(NORMAL, 'closed by the app'),
    },
    ended: (end) => {
      if (over !== null) return
      over = end
      listener?.end(end)
    },
    arrived: (text) => (listener === null ? early.push(text) : listener.message(text)),
  }
}

/** Opens `ws://127.0.0.1:<port>/acp?ticket=…`; settles once the socket is open or refused. */
function openSocket(settings: Settings, ticket: string, net: Net): Promise<Transport> {
  const url = `ws://${base(settings)}/acp?ticket=${encodeURIComponent(ticket)}`
  return new Promise((resolve, reject) => {
    let open = false
    // The socket's events reach the transport made over it, which exists once it is made.
    const late: { made: ReturnType<typeof transportOf> | null } = { made: null }
    const socket = net.socket(url, {
      open: () => {
        open = true
        if (late.made !== null) resolve(late.made.transport)
      },
      message: (data) => {
        // The daemon sends text frames only; anything else is no message of the protocol.
        if (typeof data === 'string') late.made?.arrived(data)
      },
      close: (code, reason) => {
        const words = reason || `the socket closed (${code})`
        if (open) late.made?.ended({ clean: code === NORMAL, words })
        else reject(new Error(`localixd on ${base(settings)} did not open the chat: ${words}.`))
      },
    })
    late.made = transportOf(socket)
  })
}

/** The whole way in: a ticket, then the socket. */
export async function connectDaemon(
  settings: Settings,
  net: Net,
  origin: string,
): Promise<Transport> {
  return openSocket(settings, await ticketFor(settings, net, origin), net)
}

/** The page's own `fetch` and `WebSocket`. */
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
