/**
 * What the core and its host say to each other about the daemon's connection. The host holds the
 * connection `@localix-ai/localixd-sdk` makes (its JSON-RPC peer, the line framing, `initialize`
 * and its checks); the core names each request to send by a number, and gets back its answer by
 * that number, and the daemon's own requests and notifications, all decoded by the SDK against
 * the daemon's schemas before the core sees them (S18, LS-TS-3). Every type here is the SDK's.
 */
import type {
  AgentNotifications,
  AgentRequests,
  ClientNotifications,
  ClientRequests,
  ParamsOf,
  PeerFailure,
} from '@localix-ai/localixd-sdk'
import { codes, PeerError, RpcError } from '@localix-ai/localixd-sdk'

/** A request the core sends: every agent method but `initialize`, which `connect` sends. */
export type CallMethod = Exclude<keyof AgentRequests, 'initialize'>

/** One request to send, its params its method's. */
export type DaemonCall = {
  readonly [M in CallMethod]: {
    readonly method: M
    readonly params: ParamsOf<AgentRequests[M]>
  }
}[CallMethod]

/** One notification to send. */
export type DaemonTell = {
  readonly [M in keyof AgentNotifications]: {
    readonly method: M
    readonly params: AgentNotifications[M]
  }
}[keyof AgentNotifications]

/** The daemon's requests the core answers: a chat's questions, and a device's asks of the owner. */
export const ASK_METHODS = [
  'session/request_permission',
  'elicitation/create',
  '_ai.localix/access/ask',
] as const satisfies readonly (keyof ClientRequests)[]
export type AskMethod = (typeof ASK_METHODS)[number]

/** One request the daemon put to this client, decoded. */
export type DaemonAsk = {
  readonly [M in AskMethod]: {
    readonly method: M
    readonly params: ClientRequests[M]['params']
  }
}[AskMethod]

/** The daemon's notifications the core takes; the SDK lets the others go. */
export const NOTE_METHODS = [
  'session/update',
  'elicitation/complete',
  '_ai.localix/sessions/changed',
  '_ai.localix/usage/changed',
  '_ai.localix/models/favorites_changed',
  '_ai.localix/prefs/changed',
  '_ai.localix/projects/changed',
  '_ai.localix/voice/changed',
  '_ai.localix/voice/heard',
  '_ai.localix/voice/ended',
  '_ai.localix/voice/spoke',
  '_ai.localix/voice/spoken',
  '_ai.localix/work/changed',
  '_ai.localix/work/deleted',
  '_ai.localix/work/projectChanged',
  '_ai.localix/daemon/log',
  '_ai.localix/auth/changed',
  '_ai.localix/trust/changed',
  '_ai.localix/trust/request',
  '_ai.localix/harnesses/changed',
  '_ai.localix/harnesses/preparing',
  'auth/status_update',
  '_ai.localix/access/changed',
  '_ai.localix/devices/changed',
  '_ai.localix/session/gap',
  '_ai.localix/queue/changed',
  '_ai.localix/terminals/frame',
  '_ai.localix/terminals/exited',
  '_ai.localix/terminals/title',
  '_ai.localix/terminals/secret',
  '_ai.localix/terminals/foreground',
  '_ai.localix/terminals/folder',
  '_ai.localix/terminals/status',
  '_ai.localix/terminals/step',
  '_ai.localix/terminals/bell',
  '_ai.localix/terminals/notice',
] as const satisfies readonly (keyof ClientNotifications)[]
export type NoteMethod = (typeof NOTE_METHODS)[number]

/** One notification from the daemon, decoded. */
export type DaemonNote = {
  readonly [M in NoteMethod]: {
    readonly method: M
    readonly params: ClientNotifications[M]
  }
}[NoteMethod]

/**
 * Why a request got no result: the daemon's error answer, or the SDK's reason it gave up on one
 * (a result that does not fit its schema), told with an error code all the same.
 */
export interface CallError {
  readonly code: number
  readonly message: string
  readonly data: unknown
}

/**
 * Whether the core hears of a request the SDK gave up on: a result that did not fit, a timeout or
 * a cancel it is told of; a request of a connection that closed it is not, as the core forgot
 * those when their process ended.
 */
const HEARD: { readonly [K in PeerFailure['kind']]: boolean } = {
  timeout: true,
  cancelled: true,
  decode: true,
  closed: false,
}

/**
 * How a request that got no result fails, as the core takes it: the daemon's error answer as it
 * is, anything else as an internal error with its message; null when the core is not told.
 */
export function callErrorOf(error: unknown): CallError | null {
  if (error instanceof RpcError) {
    return { code: error.code, message: error.message, data: error.data ?? null }
  }
  if (error instanceof PeerError && !HEARD[error.failure.kind]) return null
  const message = error instanceof Error ? error.message : String(error)
  return { code: codes.internalError, message, data: null }
}
