//! One link to localixd, typed by `@localix-ai/localixd-sdk`. The tab's pipe (`acp/pipe.rs`: one
//! JSON message a line, handed to the page as `recv` and `batch` frames, sent from it as a `k`
//! action) is the SDK's `Transport`; `open` connects over it as Localix Code, ACP v2 with the
//! daemon's extension, and `errorText` says why a call failed in the words the chat shows.
import {
  ConnectError,
  connect,
  PeerError,
  RpcError,
  type ClientCapabilities,
  type ClientHandlers,
  type ClientNotificationHandlers,
  type Connection,
  type Transport,
  type TransportListener,
} from '@localix-ai/localixd-sdk'
import { errorDetail } from './errors'

/** The host's word that a link began: the session's folder, localixd's version, whether it is
 *  the same chat's link again, and the chat the tab kept. */
export interface Begun {
  readonly folder: string
  readonly version?: string
  readonly again?: boolean
  readonly kept?: string | null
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

/**
 * What the chat tells localixd it can show, beside the extension's number that `connect` adds.
 * ACP v2 carries the rest the chat draws (commands' terminals, each session's state and its
 * background work, subagents, switches among the settings) in `session/update` with no
 * capability asked. It reads no file and runs no terminal of its own: localixd's agents do. It
 * offers no elicitation, so localixd asks it none.
 */
export const capabilities: ClientCapabilities = {}

/** Connects over `pipe` as Localix Code `version`. `connect` leaves the transport to its owner
 *  when it rejects, and the pipe is ours: a refusal ends it here, so nothing more is sent or heard. */
export async function open(
  link: Pipe,
  version: string,
  handlers: ClientHandlers,
  notifications: ClientNotificationHandlers,
): Promise<Connection> {
  try {
    return await connect({
    transport: link.transport,
    client: { name: 'llxcode', title: 'Localix Code', version },
    capabilities,
    handlers,
    notifications,
    // A message that does not fit the contract is let go; the page's console says which.
    onIssue: (issue) => console.warn('localixd sent what the chat could not read', issue),
    })
  } catch (error) {
    link.transport.close()
    throw error
  }
}

/** Why a call failed, as the chat says it: the daemon's own cause under a JSON-RPC error. */
export function errorText(error: unknown): string {
  if (error instanceof RpcError) {
    return errorDetail({ code: error.code, message: error.message, data: error.data })
  }
  if (error instanceof ConnectError || error instanceof PeerError) return error.message
  return error instanceof Error ? error.message : String(error)
}
