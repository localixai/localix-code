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
  PlanUsage,
  Listing,
  SettingsView,
  ViewState,
  WorkspaceView,
} from './state.ts'
import type { Item } from './transcript.ts'

export const OP_NAMES = [
  'snapshot',
  'connection',
  'sessions',
  'row',
  'row.remove',
  'session.open',
  'session.close',
  'session.meta',
  'item.put',
  'item.append',
  'items.prepend',
  'limits',
  'workspace',
  'settings',
  'draft',
  'agents',
  'host',
] as const
export type OpName = (typeof OP_NAMES)[number]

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
  | { readonly op: 'draft'; readonly draft: DraftView }
  | { readonly op: 'agents'; readonly agents: AgentsView }
