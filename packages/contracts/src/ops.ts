/**
 * Changes to the view state, as the host sends them to every webview: small enough that a
 * streaming answer costs one `item.append` per chunk, never the whole transcript. A webview
 * applies them with `@localix-code/view`'s reducer; the core keeps the same state by the same
 * reducer, so a webview that (re)opens is sent one `snapshot` and then the ops after it.
 */
import type { ItemId, SessionId } from './brand.ts'
import type { SessionMeta, SessionRow, SessionView } from './session.ts'
import type {
  AgentsView,
  ConnectionView,
  DraftView,
  HostView,
  PageFlags,
  PlanUsage,
  ProjectRow,
  Listing,
  SettingsView,
  ViewState,
  WorkspaceView,
} from './state.ts'
import type { SignInTerminal, TerminalFrame } from './terminal.ts'
import type { ShownTerminal, TerminalEntry } from './terminals.ts'
import type { Item } from './transcript.ts'
import type { DevicesView, LogView, MachineView, SystemView } from './machine.ts'
import type { LocalixAccountView } from './localix-account.ts'
import type { VoiceView } from './voice.ts'
import type { TaskView, TasksStatus, TasksView } from './tasks.ts'

/** Every op by its name: the compiler holds it to the `ViewOp` union, so a new op is named here
 *  or the build fails, and the page's decoder (`decode-host.ts`) never drops a batch that holds
 *  one it was not told of. */
const OP_KNOWN: { readonly [Name in ViewOp['op']]: true } = {
  snapshot: true,
  connection: true,
  sessions: true,
  row: true,
  'row.remove': true,
  'session.open': true,
  'session.close': true,
  'session.meta': true,
  'item.put': true,
  'item.append': true,
  'item.remove': true,
  'items.prepend': true,
  limits: true,
  workspace: true,
  host: true,
  settings: true,
  flags: true,
  favourites: true,
  projects: true,
  machine: true,
  system: true,
  devices: true,
  account: true,
  voice: true,
  tasks: true,
  task: true,
  'task.remove': true,
  'tasks.status': true,
  log: true,
  draft: true,
  agents: true,
  'signin.terminal': true,
  'terminal.frame': true,
  'terminals.list': true,
  'terminal.shown': true,
}

export const OP_NAMES = Object.keys(OP_KNOWN) as readonly ViewOp['op'][]

export type ViewOp =
  | { readonly op: 'snapshot'; readonly state: ViewState }
  | { readonly op: 'connection'; readonly connection: ConnectionView }
  | {
      readonly op: 'sessions'
      readonly rows: readonly SessionRow[]
      readonly listing: Listing
    }
  /** Inserts the row or replaces the one with its id; the list stays newest first. */
  | { readonly op: 'row'; readonly row: SessionRow }
  | { readonly op: 'row.remove'; readonly id: SessionId }
  | { readonly op: 'session.open'; readonly session: SessionView }
  | { readonly op: 'session.close'; readonly id: SessionId }
  /** Replaces the named fields of an open session's meta; the others stay. */
  | { readonly op: 'session.meta'; readonly id: SessionId; readonly meta: Partial<SessionMeta> }
  /** Replaces the item with its id, or appends it when the session has none. */
  | { readonly op: 'item.put'; readonly session: SessionId; readonly item: Item }
  /** Takes an item out: a message shown as sent that waits in the queue, or never went. */
  | { readonly op: 'item.remove'; readonly session: SessionId; readonly id: ItemId }
  /**
   * Appends text to a streaming item (`STREAMING_KINDS`) or to a terminal body of a tool item
   * (`terminal` names it). An op for an item the session does not have is ignored.
   */
  | {
      readonly op: 'item.append'
      readonly session: SessionId
      readonly id: ItemId
      readonly text: string
      readonly terminal: string | null
    }
  /** Older history, put before the first item; ids already present are skipped. */
  | { readonly op: 'items.prepend'; readonly session: SessionId; readonly items: readonly Item[] }
  | { readonly op: 'limits'; readonly limits: readonly PlanUsage[] }
  | { readonly op: 'workspace'; readonly workspace: WorkspaceView }
  | { readonly op: 'host'; readonly host: HostView }
  | { readonly op: 'settings'; readonly settings: SettingsView }
  /** The page's flags, as localixd keeps them; sent once the daemon has answered (`prefs.ts`). */
  | { readonly op: 'flags'; readonly flags: PageFlags }
  /** The starred models, as localixd keeps them. */
  | { readonly op: 'favourites'; readonly favourites: readonly string[] }
  /** The projects, as localixd keeps them. */
  | { readonly op: 'projects'; readonly projects: readonly ProjectRow[] }
  /** What localixd says of itself, as it answered (null: not yet, or no longer linked). */
  | { readonly op: 'machine'; readonly machine: MachineView | null }
  /** What the machine says of its system (null: not yet, or no longer linked). */
  | { readonly op: 'system'; readonly system: SystemView | null }
  /** The machine's devices, whole, as a screen read them. */
  | { readonly op: 'devices'; readonly devices: DevicesView }
  /** The Localix Account and its devices, as localixd holds them. */
  | { readonly op: 'account'; readonly account: LocalixAccountView }
  | { readonly op: 'voice'; readonly voice: VoiceView | null }
  /** The tasks whole: after a reset, or when a project stops being followed (`tasks.ts`). */
  | { readonly op: 'tasks'; readonly tasks: TasksView }
  | { readonly op: 'task'; readonly task: TaskView }
  | { readonly op: 'task.remove'; readonly id: string }
  | { readonly op: 'tasks.status'; readonly status: TasksStatus }
  /** Its own log as the screen follows it, whole. */
  | { readonly op: 'log'; readonly log: LogView }
  | { readonly op: 'draft'; readonly draft: DraftView }
  | { readonly op: 'agents'; readonly agents: AgentsView }
  /** The agent's sign-in program begun, answered, ended or put away (null). */
  | { readonly op: 'signin.terminal'; readonly terminal: SignInTerminal | null }
  /** A frame of a terminal's screen, folded into the one it is for (`applyFrame`). */
  | { readonly op: 'terminal.frame'; readonly frame: TerminalFrame }
  /** The daemon's terminals as last listed. */
  | { readonly op: 'terminals.list'; readonly list: readonly TerminalEntry[] }
  /** The terminal shown in place of the chat, or none. */
  | { readonly op: 'terminal.shown'; readonly pane: string; readonly shown: ShownTerminal | null }
