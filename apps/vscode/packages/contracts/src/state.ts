/**
 * The whole view state, the same in every webview: the connection to the daemon, the session
 * list, the open sessions, plan usage, the workspace's folders and the settings the ui reads.
 * Which session a webview shows is its route (`Route`), its own.
 */
import type { HarnessId, SessionId } from './brand.ts'
import type { CommandView, OptionView, SessionRow, SessionView } from './session.ts'

export const PHASES = ['starting', 'ready', 'missing', 'failed', 'stopped'] as const
/**
 * `starting`: the daemon is being started and greeted; `missing`: no `localixd` to start;
 * `failed`: it would not start or answer, or speaks another protocol; `stopped`: it ended.
 */
export type Phase = (typeof PHASES)[number]

export const ACTIONS = [
  'install',
  'install-terminal',
  'retry',
  'settings',
  'logs',
  'update-extension',
  'show-extension',
] as const
/** What the person can do about a problem. */
export type Action = (typeof ACTIONS)[number]

export interface Problem {
  readonly title: string
  readonly detail: string
  readonly actions: readonly Action[]
}

export interface HarnessView {
  readonly id: HarnessId
  readonly name: string
  /** `ready`, `missing`, `unsupported`…, as the daemon says. */
  readonly state: string
  /** A standalone SVG (inert by the daemon's S5), drawn as an image; null for none. */
  readonly icon: string | null
}

export interface ConnectionView {
  readonly phase: Phase
  readonly daemon: { readonly version: string; readonly protocol: number } | null
  readonly problem: Problem | null
  readonly harnesses: readonly HarnessView[]
  /** The device's decisions that the ui hides things by (`sessions.delete` → `deny`…). */
  readonly denied: readonly string[]
}

export const LISTINGS = ['loading', 'partial', 'complete'] as const
export type Listing = (typeof LISTINGS)[number]

export const USAGE_STATES = ['ok', 'stale', 'unavailable'] as const
/**
 * How far a harness's plan figures can be trusted: `ok`; `stale` when a window reset since the
 * harness last said (the figures are from before); `unavailable` when it says none (`reason`).
 */
export type UsageState = (typeof USAGE_STATES)[number]

/** One plan window of a harness (five hours, a week), as the harness last said it. */
export interface PlanWindow {
  readonly id: string
  readonly label: string
  /** 0 to 100. */
  readonly percent: number
  /** Ms since the epoch; null when not said. */
  readonly resetsAt: number | null
  /** When the harness said it, ms since the epoch; null when not said. */
  readonly seenAt: number | null
}

/** A harness's plan usage as localixd holds it (`_ai.localix/usage/*`), one per harness. */
export interface PlanUsage {
  readonly harness: HarnessId
  readonly state: UsageState
  /** Why it is `unavailable` (`not-supported`…); null otherwise. */
  readonly reason: string | null
  readonly windows: readonly PlanWindow[]
  /** When localixd last checked, ms since the epoch; null when never. */
  readonly checkedAt: number | null
}

/**
 * The workspace as the start page offers it: its folders, the problems VS Code reports in it
 * (errors and warnings), the files git sees changed in its repositories, and the editor in focus.
 */
export interface WorkspaceView {
  readonly folders: readonly { readonly name: string; readonly path: string }[]
  readonly problems: { readonly errors: number; readonly warnings: number }
  readonly changes: number
}

export interface SettingsView {
  /** Enter sends and Shift+Enter breaks a line; otherwise Cmd/Ctrl+Enter sends. */
  readonly enterSends: boolean
  /** Thoughts open while they stream. */
  readonly showThoughts: boolean
  /** The focused editor (its selection, else the file) is offered as context with each prompt. */
  readonly implicitContext: boolean
  /** Model values the person starred (`localix.favoriteModels`), in the order starred. */
  readonly favoriteModels: readonly string[]
  /** Model values picked most recently first, at most 8 (kept by the host across windows). */
  readonly recentModels: readonly string[]
}

/**
 * The new chat before it exists: the options it would start with, as the daemon offers them
 * without making a session (`session/options`), with the person's choices applied. The model
 * select spans every harness (each group is one); choosing a model of another harness makes that
 * the chat's harness. `loading` while the daemon is asked.
 */
export interface DraftView {
  readonly harness: HarnessId | null
  readonly options: readonly OptionView[]
  /** The commands a new chat would offer, as `session/options` said them; empty when it did not. */
  readonly commands: readonly CommandView[]
  readonly loading: boolean
}

export interface ViewState {
  readonly connection: ConnectionView
  readonly draft: DraftView
  readonly sessions: readonly SessionRow[]
  readonly listing: Listing
  readonly open: Readonly<Record<SessionId, SessionView>>
  readonly limits: readonly PlanUsage[]
  readonly workspace: WorkspaceView
  readonly settings: SettingsView
}

export const ROUTE_KINDS = ['home', 'session'] as const
/** What a webview shows: the list and a new chat, or one session. */
export type Route =
  | { readonly kind: 'home' }
  | { readonly kind: 'session'; readonly session: SessionId }
