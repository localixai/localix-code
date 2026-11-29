/**
 * The core's contract with its host: what happens (`HostEvent`) and what the host must do
 * (`Effect`). The core is a function `step(state, event, now) → { state, effects }` with no I/O
 * (LS-CORE-1): the host owns the daemon's process, the editors, the webviews, the clock and the
 * one timer the core asks for. Every kind is told apart through a registry typed over its union.
 */
import type {
  HarnessId,
  HostMessage,
  CoreIntent,
  Phase,
  PlanUsage,
  Route,
  SessionId,
  SettingsView,
  UsageState,
  ViewId,
  WorkspaceView,
} from '@localix-acp/contracts'

export interface CoreConfig {
  /** The client's name and version, sent in `initialize`. */
  readonly client: { readonly name: string; readonly version: string }
}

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
  'data',
  'exited',
  'missing',
  'due',
  'retry',
  'intent',
  'view.opened',
  'view.closed',
  'workspace',
  'settings',
  'file',
] as const
export type EventKind = (typeof EVENT_KINDS)[number]

export type HostEvent =
  /** The daemon's process started (`localixd acp`); the core greets it. */
  | { readonly kind: 'spawned' }
  /** Bytes from its stdout, as text, cut anywhere: the core frames lines. */
  | { readonly kind: 'data'; readonly chunk: string }
  /** It ended; `stderr` is its last lines, for the problem shown. */
  | {
      readonly kind: 'exited'
      readonly code: number | null
      readonly signal: string | null
      readonly stderr: string
    }
  /** No `localixd` could be found to start. */
  | { readonly kind: 'missing'; readonly searched: readonly string[] }
  /** The moment the last `timer` effect named has come. */
  | { readonly kind: 'due' }
  /** The person asked to try the daemon again. */
  | { readonly kind: 'retry' }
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
  | { readonly kind: 'settings'; readonly settings: SettingsView }
  /** The answer to a `read` effect: the file's text, or null when it does not exist. */
  | { readonly kind: 'file'; readonly request: number; readonly text: string | null }
  /** The answer to a `write` effect: whether the edit was applied. */
  | { readonly kind: 'written'; readonly request: number; readonly ok: boolean }

export const EFFECT_KINDS = [
  'spawn',
  'kill',
  'send',
  'post',
  'timer',
  'read',
  'write',
  'diff',
  'changes',
  'notify',
  'status',
  'persist',
  'log',
] as const
export type EffectKind = (typeof EFFECT_KINDS)[number]

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** What the status bar shows. */
export interface StatusView {
  readonly phase: Phase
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
  /** Write one wire message, a line without its newline. */
  | { readonly kind: 'send'; readonly line: string }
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
  | { readonly kind: 'status'; readonly status: StatusView }
  | { readonly kind: 'persist'; readonly persisted: Persisted }
  | { readonly kind: 'log'; readonly level: LogLevel; readonly text: string }

export interface Stepped<S> {
  readonly state: S
  readonly effects: readonly Effect[]
}
