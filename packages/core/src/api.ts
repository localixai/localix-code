/**
 * The core's contract with its host: what happens (`HostEvent`) and what the host must do
 * (`Effect`). The core is a function `step(state, event, now) → { state, effects }` with no I/O
 * (LS-CORE-1): the host owns the daemon's process and its connection (`@localix-ai/localixd-sdk`),
 * the editors, the webviews, the clock and the one timer the core asks for. Every kind is told
 * apart through a registry typed over its union.
 */
import type { ConnectFailure, InitializeResponse, McpServer, RpcId } from '@localix-ai/localixd-sdk'
import type {
  HarnessId,
  HostMessage,
  HostView,
  CoreIntent,
  Phase,
  PlanUsage,
  Route,
  SessionId,
  UsageState,
  ViewId,
  WorkspaceView,
} from '@localix-code/contracts'

import type { CallError, DaemonAsk, DaemonCall, DaemonNote, DaemonTell } from './link.ts'
import type { Ended } from './recovery.ts'

/** What the host keeps between runs (VS Code's workspace state), written on `persist`. */
export interface Persisted {
  /** What each webview showed. */
  readonly routes: Readonly<Record<ViewId, Route>>
  /** The sessions that were open, each with the last cursor folded, to resume after. */
  readonly open: readonly {
    readonly id: SessionId
    readonly cwd: string
    readonly cursor: string | null
  }[]
}

export const EVENT_KINDS = [
  'spawned',
  'connected',
  'refused',
  'result',
  'error',
  'asked',
  'withdrawn',
  'notified',
  'exited',
  'missing',
  'unsupported',
  'newest',
  'due',
  'retry',
  'network',
  'token',
  'wake',
  'intent',
  'view.opened',
  'view.closed',
  'workspace',
  'host',
  'mcp',
  'file',
] as const
export type EventKind = (typeof EVENT_KINDS)[number]

export type HostEvent =
  /** The daemon's process started (`localixd acp`); the host connects to it. */
  | { readonly kind: 'spawned' }
  /**
   * `connect` was answered: the daemon's whole `initialize` answer, which the core judges by the
   * SDK's own `checkInitialize` (the extension at the SDK's number, or plain ACP).
   */
  | { readonly kind: 'connected'; readonly answer: InitializeResponse }
  /** `connect` gave up: refused, another protocol, or no answer while the process runs. */
  | { readonly kind: 'refused'; readonly failure: ConnectFailure }
  /** The answer to the `call` effect numbered `call`. */
  | { readonly kind: 'result'; readonly call: number; readonly result: unknown }
  /** The error answer to the `call` effect numbered `call`. */
  | { readonly kind: 'error'; readonly call: number; readonly error: CallError }
  /**
   * The daemon asks this client something, `ask` being its request's id; the core answers with
   * `reply` or `refuse`.
   */
  | { readonly kind: 'asked'; readonly ask: RpcId; readonly request: DaemonAsk }
  /** The daemon withdrew its question (`$/cancel_request`: answered elsewhere, or its work ended). */
  | { readonly kind: 'withdrawn'; readonly ask: RpcId }
  /** A notification from the daemon. */
  | { readonly kind: 'notified'; readonly note: DaemonNote }
  /**
   * It ended; `stderr` is its last lines, for the problem shown. A connection to a machine
   * through the relay also says why (`ended`), which decides what follows (`recovery.ts`).
   */
  | {
      readonly kind: 'exited'
      readonly code: number | null
      readonly signal: string | null
      readonly stderr: string
      readonly ended?: Ended
    }
  /** No `localixd` could be found to start. */
  | { readonly kind: 'missing'; readonly searched: readonly string[] }
  /**
   * localixd's release has no build for this `system` (`<os>-<arch>`, as a release names one),
   * only for `systems`: nothing is started.
   */
  | {
      readonly kind: 'unsupported'
      readonly system: string
      readonly systems: readonly string[]
    }
  /**
   * The host looked for a newer localixd for one that speaks an older protocol, and the latest
   * release is no newer: installing it would bring the same one back. `said` is the host's own
   * way on where the general advice does not hold (a phone's server takes localixd from the app).
   */
  | { readonly kind: 'newest'; readonly said?: string }
  /** The moment the last `timer` effect named has come. */
  | { readonly kind: 'due' }
  /** The person asked to try the daemon again. */
  | { readonly kind: 'retry' }
  /** The host's network went away or came back (the browser's `offline` and `online`). */
  | { readonly kind: 'network'; readonly online: boolean }
  /** A fresh token for the account is there: a connection that waited for one is made again. */
  | { readonly kind: 'token' }
  /** A reason to doubt the connection (the page shown again, the network back, the page
   *  thawed): a live one proves it is alive (`alive.ts`). */
  | { readonly kind: 'wake' }
  /**
   * A page's intent, parsed, with a prompt's refs turned into content. The host handles the
   * editor's own intents (`mentions`, `links`, `attach`, `context.pick`, `file.*`, `code.*`,
   * `copy`, `session.pop`, `daemon`) itself, passing `daemon` `retry` as `retry`.
   */
  | { readonly kind: 'intent'; readonly view: ViewId; readonly intent: CoreIntent }
  /**
   * A page came up (its `ready`): the core posts it a snapshot and its route. `route` is what the
   * host opened the page for (an editor tab for one session); null keeps the remembered one.
   */
  | { readonly kind: 'view.opened'; readonly view: ViewId; readonly route: Route | null }
  /** A page went away; `returns`: it can come back with the same id (the sidebar's). */
  | { readonly kind: 'view.closed'; readonly view: ViewId; readonly returns: boolean }
  | { readonly kind: 'workspace'; readonly workspace: WorkspaceView }
  /** What the host does beyond the chat (`HostView`), said once as it starts: pages draw only that. */
  | { readonly kind: 'host'; readonly host: HostView }
  /**
   * The MCP servers every session this core opens, resumes or reads from now on gets, as the host
   * sets them (a server it hosts itself, say): they replace the earlier list, and sessions
   * already open keep what they were opened with. A host that sets none sends none (the list
   * starts empty).
   */
  | { readonly kind: 'mcp'; readonly servers: readonly McpServer[] }
  /** The answer to a `read` effect: the file's text, or null when it does not exist. */
  | { readonly kind: 'file'; readonly request: number; readonly text: string | null }
  /** The answer to a `write` effect: whether the edit was applied. */
  | { readonly kind: 'written'; readonly request: number; readonly ok: boolean }

export const EFFECT_KINDS = [
  'spawn',
  'kill',
  'call',
  'tell',
  'reply',
  'post',
  'timer',
  'read',
  'write',
  'diff',
  'changes',
  'folder',
  'notify',
  'status',
  'persist',
  'log',
  'refused',
] as const
export type EffectKind = (typeof EFFECT_KINDS)[number]

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** What the status bar shows. */
export interface StatusView {
  readonly phase: Phase
  /** The connection's problem is a settled fact, not a fault (localixd has no build here). */
  readonly settled: boolean
  readonly running: number
  /** Sessions with a question open to the person. */
  readonly waiting: number
  /** Pieces of work the agent keeps running after its turn, across the open sessions. */
  readonly background: number
  /**
   * The fullest plan window of the harness of the most recently active open session (else the new
   * chat's), 0 to 100; null when that harness reports none.
   */
  readonly limit: {
    readonly harness: HarnessId
    readonly state: UsageState
    readonly label: string
    readonly percent: number
    /** Ms since the epoch; null when not said. */
    readonly resetsAt: number | null
  } | null
  /** Every harness's plan usage, for the tooltip. */
  readonly plans: readonly PlanUsage[]
}

export type Effect =
  /** Start `localixd acp`. */
  | { readonly kind: 'spawn' }
  /** Stop it (the extension is deactivating, or it misbehaved). */
  | { readonly kind: 'kill' }
  /** Send a request (`method`, `params`); its answer comes back as `result` or `error`. */
  | ({ readonly kind: 'call'; readonly call: number } & DaemonCall)
  /**
   * Give up the request numbered `call`: the link tells the daemon (`$/cancel_request`) and drops
   * its answer. The core has already forgotten it.
   */
  | { readonly kind: 'abandon'; readonly call: number }
  /** Send a notification (`method`, `params`). */
  | ({ readonly kind: 'tell' } & DaemonTell)
  /** Answer the daemon's question `ask` with this result. */
  | { readonly kind: 'reply'; readonly ask: RpcId; readonly result: unknown }
  /** Post to one page, or to every page when `view` is null. */
  | { readonly kind: 'post'; readonly view: ViewId | null; readonly message: HostMessage }
  /** Send `due` at this moment (ms since the epoch); a later `timer` replaces it, null clears. */
  | { readonly kind: 'timer'; readonly at: number | null }
  /** Read a file and answer with `file` and the same request number. */
  | { readonly kind: 'read'; readonly request: number; readonly path: string }
  /**
   * Replace a file's text with `text` as one edit the person can undo, but only while it still
   * reads `expected` (the agent may have changed it again); answer with `written`.
   */
  | {
      readonly kind: 'write'
      readonly request: number
      readonly path: string
      readonly expected: string
      readonly text: string
    }
  /** Open the editor's diff view of one file's change. */
  | {
      readonly kind: 'diff'
      readonly path: string
      readonly title: string
      readonly before: string
      readonly after: string
    }
  /** Open several files' changes in one diff editor, one after another. */
  | {
      readonly kind: 'changes'
      readonly title: string
      readonly files: readonly {
        readonly path: string
        readonly before: string
        readonly after: string
      }[]
    }
  /** Tell the person outside the chat: a question waits while no page shows its session. */
  | {
      readonly kind: 'notify'
      readonly level: 'info' | 'warning' | 'error'
      readonly text: string
      readonly session: SessionId | null
    }
  /**
   * Make `folder` the workspace's one folder, on the same connection (a task opened: TERM-118
   * E6.3); a host whose folders are the editor's own leaves it out.
   */
  | { readonly kind: 'folder'; readonly folder: string }
  | { readonly kind: 'status'; readonly status: StatusView }
  /**
   * A new chat whose tools of this client's own were declared under `key` (`mcpServers`) is
   * `chat`: a call the daemon relays under that key is this chat's agent's.
   */
  | { readonly kind: 'served'; readonly key: string; readonly chat: SessionId }
  | { readonly kind: 'persist'; readonly persisted: Persisted }
  | { readonly kind: 'log'; readonly level: LogLevel; readonly text: string }
  /**
   * A request the daemon refused, its refusal shown to the person as a line of its own: which
   * method it was and the code alone, never its params or answer, so the host can say so where it
   * reports failures (the page's Sentry).
   */
  | { readonly kind: 'refused'; readonly method: string; readonly code: number }

export interface Stepped<S> {
  readonly state: S
  readonly effects: readonly Effect[]
}
