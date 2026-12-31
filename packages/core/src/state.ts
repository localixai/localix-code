/**
 * The core's whole state: the view state (kept only by applying the ops it posts), the requests
 * sent and not answered, the connection's own facts, and per open session what the view does not
 * hold (the last cursor, the history mark, prompts waiting for their echo, terminals, patches).
 */
import type { Brings, Saying, VoiceRun, VoiceTag } from './voice-types.ts'
import type {
  Answer,
  AgentAction,
  AskId,
  AskKind,
  BackgroundKind,
  HarnessId,
  ItemId,
  PromptKey,
  PromptPart,
  Route,
  SessionId,
  TurnView,
  ShellRule,
  SubagentPhase,
  ToolBody,
  ViewId,
  ViewState,
} from '@localix-code/contracts'
import type { McpServer, RpcId } from '@localix-ai/localixd-sdk'
import type { PatchFile } from '@localix-code/patch'

import type { Conn } from './conn.ts'
import type { DaemonAsk } from './link.ts'
import type { QueueLive, QueueTag } from './queue-types.ts'
import { NO_QUEUE } from './queue-types.ts'
import type { ChangeTag, ListTag, TasksCore } from './tasks/types.ts'

/** What a call on one of the person's terminals was for, by which its answer is read. */
export type TermCall =
  | { readonly action: 'open'; readonly pane: string; readonly openSeq: number }
  | { readonly action: 'attach' | 'scroll' | 'resize'; readonly pane: string; readonly id: string }
  | { readonly action: 'list' | 'follow' | 'other' }

/** Per-terminal in-flight scroll and resize coalescing state (`terminal-flow.ts`). */
export interface TermFlow {
  readonly scrollFlight: number
  readonly pendingScroll: number
  readonly resizing: boolean
  readonly pendingSize: { readonly cols: number; readonly rows: number } | null
  readonly sentSize: { readonly cols: number; readonly rows: number } | null
}

/** The first prompt a new session is to send (`session.new` with a prompt). */
export interface Launch {
  readonly key: PromptKey
  readonly parts: readonly PromptPart[]
}

/** What a request was sent for: its answer is handled by the entry for its kind. */
export type Tag =
  | { readonly kind: 'list'; readonly page: number }
  | { readonly kind: 'usage' }
  /** The starred models asked or changed (`favourites.ts`). */
  | { readonly kind: 'favourites' }
  | { readonly kind: 'star' }
  /** A session's app said, and an app's picture asked (`apps.ts`). */
  | { readonly kind: 'app' }
  /** This window's tools said for every chat (`serve-tools.ts`). */
  | { readonly kind: 'serve' }
  | { readonly kind: 'picture'; readonly app: string }
  /** The projects asked (`projects`), one pinned or forgotten (`project`), and this
   *  connection's hold of a workspace folder (`projectOpen`, `projectClose`) (`projects.ts`). */
  | { readonly kind: 'projects' }
  | { readonly kind: 'project' }
  | { readonly kind: 'projectOpen'; readonly folder: string }
  | { readonly kind: 'projectClose' }
  /** The settings asked (`prefs`) or one changed (`pref`) (`prefs.ts`). */
  | { readonly kind: 'prefs' }
  | { readonly kind: 'pref' }
  /** The daemon's own facts, restart and log (`machine.ts`). */
  | { readonly kind: 'machine' }
  /** A doubted connection asked to prove it is alive (`alive.ts`). */
  | { readonly kind: 'alive' }
  | { readonly kind: 'restart' }
  | { readonly kind: 'logs' }
  | { readonly kind: 'follow' }
  /** The machine's system (`system`), its devices read (`devices`) and one revoked (`revoke`)
   *  (`devices.ts`). */
  | { readonly kind: 'system' }
  | { readonly kind: 'devices' }
  | { readonly kind: 'revoke' }
  | { readonly kind: 'deviceSet' }
  /** The Localix Account and its devices (`localix-account.ts`): the sign-in asked (`account`) or
   *  begun (`accountBegin`); an act answered by the devices as they are now (`trust`), or by
   *  nothing to show (`accountAct`), or the sign-out, shown at once and read again if refused
   *  (`accountOut`); the requests waiting (`trustRequests`). `what` names the act
   *  for its refusal; `rid` the request it answers, gone once answered. */
  | { readonly kind: 'account' }
  | { readonly kind: 'accountBegin' }
  | ListTag
  /** The languages read or changed, and a voice's calls (`voice.ts`). */
  | VoiceTag
  | ChangeTag
  | { readonly kind: 'accountAct'; readonly what: string }
  | { readonly kind: 'accountOut'; readonly what: string }
  /** An act on the account's devices; `shell`, the terminal rule an approval sets once answered. */
  | {
      readonly kind: 'trust'
      readonly what: string | null
      readonly rid: string | null
      readonly shell?: ShellRule
    }
  | { readonly kind: 'trustRequests' }
  | { readonly kind: 'catalog' }
  /** Every harness's ways and the program it needs (`harnesses/list`). */
  | { readonly kind: 'harnesses' }
  /**
   * A change on an agent; `signInBy`, the way a sign-out for a switch of account signs in by;
   * `method`, the way a sign-in was asked by.
   */
  | {
      readonly kind: 'agent'
      readonly id: HarnessId
      readonly action: AgentAction
      readonly signInBy?: string
      readonly method?: string
    }
  /** `tries`: how often it was asked before and failed to answer in time. */
  | { readonly kind: 'signedIn'; readonly id: HarnessId; readonly tries: number }
  /** A call on the terminal an agent's sign-in program runs on. */
  | {
      readonly kind: 'terminal'
      readonly id: HarnessId
      readonly action: 'open' | 'input' | 'resize' | 'close'
    }
  /** A call on one of the person's terminals (`person-terminals.ts`). */
  | ({ readonly kind: 'term' } & TermCall)
  | { readonly kind: 'watch' }
  | {
      readonly kind: 'new'
      readonly view: ViewId | null
      readonly cwd: string
      /** The key the chat's own tools were declared under (`mcpServers`), until it has an id. */
      readonly served: string
      /** The first prompt to send once it is made, and answer the page with `launch`. */
      readonly launch: Launch | null
    }
  | { readonly kind: 'resume'; readonly session: SessionId }
  | { readonly kind: 'history'; readonly session: SessionId }
  /** A call read whole (`whole-tool.ts`). */
  | { readonly kind: 'step'; readonly session: SessionId; readonly tool: ItemId }
  /** What was asked of the chat's queue. */
  | QueueTag
  | { readonly kind: 'option'; readonly session: SessionId }
  | { readonly kind: 'delete'; readonly session: SessionId }
  | { readonly kind: 'rename'; readonly session: SessionId }
  | { readonly kind: 'cancelTool'; readonly session: SessionId }
  | { readonly kind: 'cancelTerminal'; readonly session: SessionId }
  /** A chat not open here, resumed only to read its newest turns for a prompt on its way. */
  | { readonly kind: 'peek'; readonly chat: SessionId }
  /** That chat closed again once read. */
  | { readonly kind: 'unpeek'; readonly chat: SessionId }
  /** The new chat's options (`session/options`), the `fetch`-th asked: only the last counts. */
  | { readonly kind: 'draft'; readonly fetch: number }

export type TerminalBody = Extract<ToolBody, { kind: 'terminal' }>

/** What the core keeps of an open session beside its view. */
export interface Live extends QueueLive {
  readonly cwd: string
  /** The last `ai.localix/cursor` folded: a respawned daemon resumes after it. */
  readonly cursor: string | null
  /** The cursor when the last turn ended or the chat's page was folded: what is persisted. */
  readonly turnCursor: string | null
  /** Where older history is read (`ai.localix/history` `older`). */
  readonly older: string | null
  /** A `session/resume` was sent on this connection. */
  readonly resumed: boolean
  /** Its opening was refused on this connection: nothing of it is told here (`opening.ts`). */
  readonly refused: boolean
  /** A message's id → the optimistic item its echo confirmed: its content is already shown. */
  readonly echoes: Readonly<Record<string, ItemId>>
  /** The person stopped the turn that runs, and wrote nothing since. */
  readonly cancelled: boolean
  /** The chat's turn as it ended, while a question left open keeps the chat waiting (`turn.ts`). */
  readonly rested: TurnView | null
  /** A terminal's id → the tool item showing it. */
  readonly terminals: Readonly<Record<string, ItemId>>
  /** Its older history was found gone and the chat opened anew for it (`older.ts`). */
  readonly reread: boolean
  /** It was opened mid-turn with what localixd saw of it: the rest is read after the turn. */
  readonly partial: boolean
  /** Terminals heard of before a tool showed them. */
  readonly orphans: Readonly<Record<string, TerminalBody>>
  /** Orphans whose output is partly with the daemon (`ToolItem.rest`). */
  readonly partOrphans: Readonly<Record<string, true>>
  /** A terminal's id → the bytes of a character its last chunk of output did not finish. */
  readonly tails: Readonly<Record<string, readonly number[]>>
  /** Each tool's patch per file, `tool \0 path`, for the diff view. */
  readonly patches: Readonly<Record<string, PatchFile>>
  readonly planId: string | null
  /**
   * Subagents launched in the session: by their launching tool call's id (`ai.localix/subagent`),
   * or by their own session's id (an ACP v2 `subagent_update`).
   */
  readonly marks: Readonly<Record<string, SubagentMark>>
  /** The work the agent keeps running after its turn, as the last `state_update` listed it. */
  readonly background: readonly WorkRef[]
  /** Terminals the harness lets be stopped alone (`capabilities.cancel`), by id. */
  readonly stoppable: Readonly<Record<string, boolean>>
  /** The person's message coming in now, as the agent said it: its chips are read from it. */
  readonly said: { readonly id: ItemId; readonly parts: readonly PromptPart[] } | null
  /** The page said neither how its turn began nor how it ended (a turn longer than the page): taken
   *  for ended until the session's row says that it goes on. */
  readonly turnUnsaid: boolean
  /** The messages the agent said whole (`agent_message`), not in chunks: each holds all of its own. */
  readonly wholes: Readonly<Record<string, true>>
}

/** Part `index` of the prompt `key` on its way in `session`, waiting for a chat's text. */
export interface Hole {
  readonly session: SessionId
  readonly key: PromptKey
  readonly index: number
}

/** A chat resumed only to be read: the parts that wait for its page (`handover-answer.ts`). */
interface Peek {
  readonly holes: readonly Hole[]
}

/** What the harness said of a subagent: its name, where it runs, who launched it, its report. */
export interface SubagentMark {
  readonly name: string | null
  readonly background: boolean
  readonly parent: string | null
  readonly report: string | null
  readonly startedAt: number | null
  /** Its own session's state, for a subagent that runs as one; null for a marked one. */
  readonly session: ChildSession | null
}

/** A subagent's own ACP v2 session, as its parent's `subagent_update` and its own updates say. */
export interface ChildSession {
  readonly title: string | null
  readonly phase: SubagentPhase
  readonly endedAt: number | null
  /** `capabilities.cancel`: `session/cancel` on it stops it alone. */
  readonly cancel: boolean
}

/** One piece of background work as ACP lists it: its kind and its id. */
export interface WorkRef {
  readonly kind: BackgroundKind
  readonly id: string
}

/** A question of a chat no view here has open, as it came: shown once one has. */
export interface UnshownAsk {
  /** The daemon's request's id. */
  readonly ask: RpcId
  readonly request: Extract<DaemonAsk, { method: SessionAsk }>
}

/** The methods a session's question comes by. */
type SessionAsk = 'session/request_permission' | 'elicitation/create'

/** A question the daemon put to this client, by the id it gave the ask. */
export interface AskRef {
  /** The chat it is asked in; null for a question of a sign-in (`signIn`). */
  readonly session: SessionId | null
  /** The subagent of that chat that asks it; null for the chat's own agent. */
  readonly subagent: string | null
  /** The agent whose sign-in asks it; null for a chat's question. */
  readonly signIn: HarnessId | null
  /** The daemon's request's id, which `reply` and `refuse` answer. */
  readonly ask: RpcId
  readonly kind: AskKind
  readonly elicitation: string | null
}

/** A question of the connection that ended, by the id it had (`kept-asks.ts`). */
export interface KeptAsk {
  readonly session: SessionId
  /** What makes it the same question when it is asked again. */
  readonly same: string
  /** What the person answered meanwhile; null, its card still stands. */
  readonly answer: Answer | null
  /** Until when it is waited for, once its chat is back; null before. */
  readonly until: number | null
}

/** An answer just given, until it is sure to have come (`kept-asks.ts`). */
interface ToldAnswer {
  readonly id: AskId
  /** When it was given, ms. */
  readonly at: number
  readonly kept: KeptAsk
}

/** Some tools' changes to one file: the tools as asked, put in order when used. */
export interface FileChange {
  readonly session: SessionId
  readonly path: string
  readonly tools: readonly ItemId[]
}

/** What a file is read for, by the number of its `read`. */
export type FileRead =
  /** The tools' change to the file in the diff view. */
  | ({ readonly kind: 'diff' } & FileChange)
  /** Putting the file back as before the first of the tools. */
  | ({ readonly kind: 'undo' } & FileChange)
  /** One file of a review of several tools' changes. */
  | { readonly kind: 'review'; readonly review: number; readonly index: number }

/** One tool's change to a file, and whether it has landed. */
export interface Step {
  readonly tool: ItemId
  readonly patch: PatchFile
  readonly done: boolean
}

/** Several tools' changes shown in one diff editor, waiting for the files they read. */
export interface Review {
  readonly title: string
  /** Per file, its tools' changes in the order they were made. */
  readonly files: readonly { readonly path: string; readonly steps: readonly Step[] }[]
  /** The file's text now, by its index in `files`, as the reads come back. */
  readonly texts: Readonly<Record<number, string>>
  readonly waiting: number
}

/** The next request's number (never reused in a run) and those waiting for an answer. */
interface Calls {
  readonly next: number
  readonly pending: Readonly<Record<number, Tag>>
}

export interface CoreState {
  readonly view: ViewState
  /** The requests sent on this process and not answered, by their number, each with its tag. */
  readonly calls: Calls
  readonly conn: Conn
  readonly live: Readonly<Record<SessionId, Live>>
  /** Recently touched open session IDs (oldest first) for bounded LRU eviction. */
  readonly openOrder: readonly SessionId[]
  readonly asks: Readonly<Record<AskId, AskRef>>
  /** Questions of chats not open here, unanswered (`asks.ts`), by the id each is shown under. */
  readonly unshown: Readonly<Record<AskId, UnshownAsk>>
  /** Questions kept through a drop until they are asked again (`kept-asks.ts`). */
  readonly kept: Readonly<Record<AskId, KeptAsk>>
  /** The answers given lately, which a line gone dead with no close may have lost. */
  readonly told: readonly ToldAnswer[]
  /** A device's asks of the machine's owner, by the id the view shows: localixd's request's id. */
  readonly accessAsks: Readonly<Record<string, RpcId>>
  readonly routes: Readonly<Record<ViewId, Route>>
  /** The MCP servers the host set (`mcp` event): sent in every `session/new` and `session/resume`. */
  readonly mcp: readonly McpServer[]
  readonly views: readonly ViewId[]
  readonly reads: Readonly<Record<number, FileRead>>
  readonly reviews: Readonly<Record<number, Review>>
  /** The new chat's options: the last `session/options` asked, and what the person chose. */
  readonly draft: {
    readonly fetch: number
    readonly chosen: Readonly<Record<string, string | boolean>>
    /** The folder a page drafts in (`draft.folder`); null for the workspace's first. */
    readonly cwd: string | null
  }
  /**
   * The workspace's folders held open on this connection, each with the project root localixd
   * answered (null while the open is asked) (`projects.ts`).
   */
  readonly held: Readonly<Record<string, string | null>>
  /** The person's settings: localixd's map, this client's changes on top (`prefs.ts`). */
  readonly prefs: Readonly<Record<string, unknown>>
  /** Whether localixd has said its map yet: the page flags are sent only after (`prefs.ts`). */
  readonly prefsHeard: boolean
  /** Chats resumed only to be read for a prompt on its way, by id. */
  readonly peeks: Readonly<Record<SessionId, Peek>>
  /** Undos written, waiting for their `written`. */
  readonly writes: Readonly<Record<number, FileChange>>
  /** The next number for an id the core makes (a notice's, a file read's, a review's). */
  readonly seq: number
  /** Whether the person is at the window (`term.looking`): a terminal shown here is in sight. */
  readonly looking: boolean
  /** In-flight scroll and resize coalescing per open terminal (`terminal-flow.ts`). */
  readonly termFlow: Readonly<Record<string, TermFlow>>
  /** The voices pages began, by the pages' own ids (`voice.ts`). */
  readonly voices: Readonly<Record<string, VoiceRun>>
  /** What there is to speak and to hear with, and what pages asked to be brought (`voice-brings.ts`). */
  readonly brings: Brings
  /** What localixd says aloud for a page now (`saying.ts`). */
  readonly saying: Saying | null
  /** Latest open call sequence per pane, so superseded terminal opens are closed on arrival. */
  readonly paneOpens: Readonly<Record<string, number>>
  /** Resize requested while a pane was opening or recovering, applied once it is running. */
  readonly panePendingSize: Readonly<
    Record<string, { readonly cols: number; readonly rows: number }>
  >
  /** The tasks beyond the view: the machine's cursor, the lists followed, the changes sent. */
  readonly tasks: TasksCore
  /** What the last `status` and `persist` effects said, to send them only on a change. */
  readonly said: { readonly status: string; readonly persist: string }
}

export function newLive(cwd: string): Live {
  return {
    cwd,
    cursor: null,
    turnCursor: null,
    older: null,
    resumed: false,
    refused: false,
    echoes: {},
    ...NO_QUEUE,
    cancelled: false,
    rested: null,
    terminals: {},
    reread: false,
    partial: false,
    orphans: {},
    partOrphans: {},
    tails: {},
    patches: {},
    planId: null,
    marks: {},
    background: [],
    stoppable: {},
    said: null,
    turnUnsaid: false,
    wholes: {},
  }
}

/** The newest `most` entries of `record`, in the order they were put in. */
export function newest<V>(
  record: Readonly<Record<string, V>>,
  most: number,
): Readonly<Record<string, V>> {
  const entries = Object.entries(record)
  return entries.length <= most ? record : Object.fromEntries(entries.slice(-most))
}

/** The record without `key`. */
export function without<K extends PropertyKey, V>(
  record: Readonly<Record<K, V>>,
  key: K,
): Readonly<Record<K, V>> {
  const { [key]: _gone, ...rest } = record
  return rest as Readonly<Record<K, V>>
}
