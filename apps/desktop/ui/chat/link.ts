//! The tab's pipe to localixd (`acp/pipe.rs`: one JSON message a line, handed to the page as
//! `recv` and `batch` frames, sent from it as a `k` action) as the SDK's `Transport`, which the
//! runtime's link connects over; and the host's frames about the link (`begun`, `ended`).
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

/** The host's word that a link began: the session's folder, localixd's version, whether it is
 *  the same chat's link again, and the chat the tab kept. */
export interface Begun {
  readonly folder: string
  readonly version?: string
  readonly again?: boolean
  readonly kept?: string | null
  /** Where the chat's agents reach the window's tools, and the token they send; none when the
   *  window serves them none. */
  readonly mcp?: unknown
}

/** The window's MCP server as a session is given it, from what a `begun` frame says: none when
 *  the frame names no address and token. */
export function windowServer(mcp: unknown): { readonly url: string; readonly token: string } | null {
  if (typeof mcp !== 'object' || mcp === null) return null
  const { url, token } = mcp as { readonly url?: unknown; readonly token?: unknown }
  return typeof url === 'string' && typeof token === 'string' && url !== '' && token !== '' ? { url, token } : null
}

/** What a frame of the host about the link may hold, each field checked before it is read. */
interface Told {
  readonly folder?: unknown
  readonly crashed?: unknown
  readonly version?: unknown
  readonly missing?: unknown
  readonly why?: unknown
  readonly command?: unknown
}
const toldOf = (value: unknown): Told => (typeof value === 'object' && value !== null ? value : {})
const wordsOf = (value: unknown): string => (typeof value === 'string' ? value : '')

// The host's frames are its own shapes: one that names its folder is a link that began.
export const isBegun = (value: unknown): value is Begun => typeof toldOf(value).folder === 'string'

/** What the host's frames about localixd say (`closed`, `installing`, `failed`): whether it
 *  crashed, the version being installed, whether it could not be installed, why, and the command
 *  that installs it by hand. */
export function linkFrame(data: unknown) {
  const told = toldOf(data)
  return {
    crashed: Boolean(told.crashed),
    version: wordsOf(told.version),
    missing: Boolean(told.missing),
    why: wordsOf(told.why),
    command: typeof told.command === 'string' ? told.command : undefined,
  }
}

/** The pipe of one link as a transport, and the host's frames handed to it. */
export interface Pipe {
  readonly transport: Transport
  /** One message the host handed the page: a `recv` frame's, or one of a `batch`'s. */
  readonly receive: (message: unknown) => void
  /** The link ended (the host said so, or a newer link took its place); nothing arrives after. */
  readonly end: (reason: string) => void
}

/** A pipe whose messages go out through `wire` as JSON text. The host hands messages in already
 *  parsed (`A("batch", [...])`), and they go to the SDK as the values they are: it checks and
 *  orders them as it does text, with no second parse. */
export function pipe(wire: (text: string) => void): Pipe {
  let listener: TransportListener | null = null
  let ended = false
  const end = (reason: string): void => {
    if (ended) return
    ended = true
    listener?.end(reason)
  }
  return {
    transport: {
      send: (text) => {
        if (!ended) wire(text)
      },
      start: (heard) => {
        listener = heard
      },
      // The page cannot end the child: the host does as the tab loads again or closes.
      close: () => end('the link was closed'),
    },
    receive: (message) => {
      if (!ended) listener?.value(message)
    },
    end,
  }
}
