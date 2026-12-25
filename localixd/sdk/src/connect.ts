/**
 * A connection to localixd: the client-role peer over a host's transport, `initialize` sent with
 * this client's capabilities and the extension advertised (`ai.localix/protocol`), and the answer
 * checked before anything else is said (`handshake.ts`). The daemon's answer decides what the
 * client gets: plain ACP always, the extension (`localix`) only when the daemon advertised the
 * same protocol number.
 */
import { acpOf, localixOf } from './api.js'
import type {
  AcpApi,
  ClientHandlers,
  ClientNotificationHandlers,
  ClientPeer,
  LocalixApi,
} from './api.js'
import { ConnectError } from './errors.js'
import { createPartialPeer } from './generated/protocol.js'
import { PeerError, RpcError } from './generated/runtime/errors.js'
import type { PeerIssue, SignalLike, Timers } from './generated/runtime/types.js'
import type {
  ClientCapabilities,
  DaemonMeta,
  Implementation,
  InitializeResponse,
} from './generated/types.js'
import { ACP_VERSION, checkInitialize, initializeParams, LOCALIX_PROTOCOL } from './handshake.js'
import type { TooLong } from './sent.js'
import { tooLong } from './sent.js'
import type { Transport } from './transport.js'

/** What `connect` needs. */
export interface ConnectOptions {
  readonly transport: Transport
  /** Who this client is, as `initialize` names it. */
  readonly client: Implementation
  /** ACP capabilities this client has; the extension's advertisement is added to their `_meta`. */
  readonly capabilities?: ClientCapabilities
  /** Answers to the daemon's requests: a permission question at least. */
  readonly handlers: ClientHandlers
  /** What to do with each notification; ones without a handler are let go. */
  readonly notifications?: ClientNotificationHandlers
  /**
   * Called once `initialize` is on its way, before its answer: what is asked here goes right after
   * it and saves a round trip, on a transport that connects slowly most of all. Plain ACP alone,
   * since the daemon has not said yet that it speaks the extension. The answers come after
   * `initialize`'s; when `connect` rejects, these requests fail as closed. A transport may put the
   * first messages where they can be replayed (`docs/link.md`, "Opening: IK"), so ask for nothing
   * here that acts twice when it is heard twice.
   */
  readonly ahead?: (acp: AcpApi) => void
  /** Aborting it gives up on `initialize`. */
  readonly signal?: SignalLike
  /** How long to wait for the `initialize` answer. */
  readonly timeoutMs?: number
  /** The timers requests wait with; the platform's when not given. */
  readonly timers?: Timers
  /**
   * Runs `run` after a turn of the host's event loop: after an answer settles a request, the next
   * message is handed over only then, so the code awaiting the answer runs first (wire order).
   * The platform's `setImmediate`, `MessageChannel` or `setTimeout` when not given, one for
   * every connection of the program.
   */
  readonly turn?: (run: () => void) => void
  /** What the peer could not hand to code: a frame it could not read, a stray answer. */
  readonly onIssue?: (issue: PeerIssue) => void
}

/** A connection to the daemon, after a checked `initialize`. */
export interface Connection {
  /** Plain ACP v2. */
  readonly acp: AcpApi
  /** The extension: `null` when the daemon did not advertise it. */
  readonly localix: LocalixApi | null
  /** The ACP version both sides speak. */
  readonly protocolVersion: typeof ACP_VERSION
  /** The daemon's whole `initialize` answer: its name, version and capabilities. */
  readonly agent: InitializeResponse
  /** What the daemon said of itself and this device (`ai.localix/daemon`), when it said it. */
  readonly daemon: DaemonMeta | null
  /**
   * Settles once the transport ended, with why when it knows, and only after every message the
   * daemon sent before the end was handed to code and the requests left were failed as closed.
   */
  readonly ended: Promise<unknown>
  /** Ends the connection: requests in flight fail, the transport closes. */
  readonly close: () => void
}

/**
 * Connects over `options.transport`; rejects with a `ConnectError` that says why it could not.
 * What the daemon sends reaches code in the wire's order: an answer's awaiting code runs before
 * the handler of the message after it (the peer's `turn`).
 *
 * The transport is the host's: it made it, and `connect` never closes it. When `connect` rejects
 * (the daemon refused, the answer did not check, the wait was given up), it stops its own peer
 * (nothing more is sent on the transport or handed to code) and leaves the transport open for the
 * host to close, keep or retry on. Once connected, `Connection.close` closes it, on the host's
 * word. When the transport ends, what already arrived is still delivered in order, then the
 * requests left fail as closed, then `ended` settles (the peer's `end`).
 */
export async function connect(options: ConnectOptions): Promise<Connection> {
  const peer = startPeer(options)
  const { promise: end, resolve: ended } = Promise.withResolvers<unknown>()
  let unsubscribe: (() => void) | null = null
  const stopSending = (): void => {
    unsubscribe?.()
    unsubscribe = null
  }
  options.transport.start({
    message: (text) => peer.receive(text),
    value: (message) => peer.receiveValue(message),
    end: (reason) => {
      stopSending()
      void peer.end(reason).then(() => ended(reason))
    },
  })
  unsubscribe = peer.subscribe((text) => {
    const error = tooLong(text)
    if (error) return unsent(peer, options, text, error)
    try {
      options.transport.send(text)
    } catch (reason) {
      stopSending()
      void peer.end(reason).then(() => ended(reason))
    }
  })
  try {
    const answered = initialize(peer, options)
    options.ahead?.(acpOf(peer))
    const answer = await answered
    const verdict = checkInitialize(answer)
    if (!verdict.ok) throw new ConnectError(verdict.failure)
    const localix = verdict.extension ? localixOf(peer, LOCALIX_PROTOCOL, verdict.daemon) : null
    return {
      acp: acpOf(peer),
      localix,
      daemon: verdict.daemon,
      protocolVersion: ACP_VERSION,
      agent: answer,
      ended: end,
      close: () => {
        stopSending()
        peer.close()
        options.transport.close()
      },
    }
  } catch (error) {
    peer.close()
    stopSending()
    throw error
  }
}

/**
 * A message too long to send: a request of the client's fails with why, as if the daemon had refused
 * it; a request of the daemon's is answered with it; a notification is reported (`onIssue`).
 */
function unsent(peer: ClientPeer, options: ConnectOptions, text: string, error: TooLong): void {
  const { id, method } = JSON.parse(text) as { readonly id?: unknown; readonly method?: string }
  if (method !== undefined && id === undefined)
    return options.onIssue?.({ kind: 'notification', method, error })
  const answer = { jsonrpc: '2.0', id: id ?? null, error }
  if (method === undefined) return options.transport.send(JSON.stringify(answer))
  // After the call that made it, which its answer is for.
  void Promise.resolve().then(() => peer.receiveValue(answer))
}

function startPeer(options: ConnectOptions): ClientPeer {
  return createPartialPeer({
    as: 'client',
    to: 'agent',
    handlers: options.handlers,
    ...(options.notifications === undefined ? {} : { notifications: options.notifications }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.turn === undefined ? {} : { turn: options.turn }),
    ...(options.onIssue === undefined ? {} : { onIssue: options.onIssue }),
  })
}

/** Sends `initialize` and waits for its answer, as a `ConnectError` when none comes. */
async function initialize(peer: ClientPeer, options: ConnectOptions): Promise<InitializeResponse> {
  try {
    return await peer.request(
      'initialize',
      initializeParams(options.client, options.capabilities),
      {
        ...(options.signal === undefined ? {} : { signal: options.signal }),
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      },
    )
  } catch (error) {
    if (error instanceof RpcError) throw new ConnectError({ kind: 'refused', error })
    if (error instanceof PeerError) throw new ConnectError({ kind: 'peer', error })
    throw error
  }
}
