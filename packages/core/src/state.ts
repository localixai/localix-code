/**
 * The core's whole state: the view state (kept only by applying the ops it posts), the requests
 * sent and not answered, the connection's own facts, and per open session what the view does not
 * hold (the last cursor, the history mark, prompts waiting for their echo, terminals, patches).
 */
import type {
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
  ShellRule,
  SubagentPhase,
  ToolBody,
  ViewId,
  ViewState,
} from '@localix-code/contracts'
import type { McpServer, RpcId } from '@localix-ai/localixd-sdk'
import type { PatchFile } from '@localix-code/patch'

import type { ChangeTag, ListTag, TasksCore } from './tasks/types.ts'

/** The first prompt a new session is to send (`session.new` with a prompt). */
/** What a call on one of the person's terminals was: its answer is read by it. */
export type TermAction = 'list' | 'open' | 'attach' | 'follow' | 'scroll' | 'resize' | 'other'

/** Per-terminal in-flight scroll and resize coalescing state (`terminal-flow.ts`). */
export interface TermFlow {
  readonly scrollFlight: number
  readonly pendingScroll: number
  readonly resizing: boolean
  readonly pendingSize: { readonly cols: number; readonly rows: number } | null
  readonly sentSize: { readonly cols: number; readonly rows: number } | null
}

export interface Launch {
  readonly key: PromptKey
  readonly parts: readonly PromptPart[]
}

/** What a request was sent for: its answer is handled by the entry for its kind. */
export type Tag =
  | { readonly kind: 'list'; readonly page: number }
  | { readonly kind: 'since' }
  | { readonly kind: 'usage' }
  /** The starred models asked or changed (`favourites.ts`). */
  | { readonly kind: 'favourites' }
  | { readonly kind: 'star' }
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
  | { readonly kind: 'workSince' }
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
  | { readonly kind: 'signedIn'; readonly id: HarnessId }
  /** A call on the terminal an agent's sign-in program runs on. */
  | {
      readonly kind: 'terminal'
      readonly id: HarnessId
      readonly action: 'open' | 'input' | 'close'
    }
  /** A call on one of the person's terminals (`person-terminals.ts`). */
  | {
      readonly kind: 'term'
      readonly action: TermAction
      readonly pane?: string
      readonly id?: string
      readonly openSeq?: number
    }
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
  | { readonly kind: 'prompt'; readonly session: SessionId; readonly key: PromptKey }
  | { readonly kind: 'option'; readonly session: SessionId }
  | { readonly kind: 'delete'; readonly session: SessionId }
  | { readonly kind: 'rename'; readonly session: SessionId }
  | { readonly kind: 'cancelTool'; readonly session: SessionId }
  | { readonly kind: 'cancelTerminal'; readonly session: SessionId }
  /** A chat not open here, resumed only to read its newest turns for a held prompt. */
  | { readonly kind: 'peek'; readonly chat: SessionId }
  /** That chat closed again once read. */
  | { readonly kind: 'unpeek'; readonly chat: SessionId }
  /** The new chat's options (`session/options`), the `fetch`-th asked: only the last counts. */
  | { readonly kind: 'draft'; readonly fetch: number }

export type TerminalBody = Extract<ToolBody, { kind: 'terminal' }>

/** One `session/update` held while a session replays, folded atomically when replay ends. */
export interface BufferedUpdate {
  readonly update: Readonly<Record<string, unknown>>
  readonly at: number | null
  readonly cursor: string | null
  readonly params: Readonly<Record<string, unknown>> | null
  /** Subagent session id when the update arrived on a child session; null for the chat itself. */
  readonly subagent: string | null
}

/** A mode explicitly chosen by the person for a session, kept across reconnects. */
interface ChosenMode {
  readonly option: string
  readonly value: string
}

/** What the core keeps of an open session beside its view. */
export interface Live {
  readonly cwd: string
  /** The last `ai.localix/cursor` folded: a respawned daemon resumes after it. */
  readonly cursor: string | null
  /** The cursor when the last turn ended or the replay completed: what is persisted. */
  readonly turnCursor: string | null
  /** Where older history is read (`ai.localix/history` `older`). */
  readonly older: string | null
  /** A `session/resume` was sent on this connection. */
  readonly resumed: boolean
  /** A message's id → the optimistic item its echo confirmed: its content is already shown. */
  readonly echoes: Readonly<Record<string, ItemId>>
  /** Prompts sent and not yet echoed. */
  readonly sent: readonly PromptKey[]
  /** A prompt was sent and its turn has not ended. */
  readonly inFlight: boolean
  /** The person cancelled the running turn: the queue waits. */
  readonly cancelled: boolean
  /** The turn was stopped to send a queued prompt now: the queue goes on when it ends. */
  readonly rushing: boolean
  /** A terminal's id → the tool item showing it. */
  readonly terminals: Readonly<Record<string, ItemId>>
  /** Terminals heard of before a tool showed them. */
  readonly orphans: Readonly<Record<string, TerminalBody>>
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
  /** A prompt shown and waiting for the chats it hands over to be read, before it is sent. */
  readonly held: Held | null
  /** The person's message coming in now, as the agent said it: its chips are read from it. */
  readonly said: { readonly id: ItemId; readonly parts: readonly PromptPart[] } | null
  /** Updates buffered while `open !== 'live'`, folded in one pass when replay completes. */
  readonly replayBuffer: readonly BufferedUpdate[]
  /** Child subagent session ids announced inside `replayBuffer`, so their updates buffer too. */
  readonly replayChildren: readonly string[]
  /** When true, the next replay commit folds onto a fresh blank view instead of existing items. */
  readonly replayReset: boolean
  /** Mode explicitly picked on this session, re-applied if a resume resets it. */
  readonly chosenMode: ChosenMode | null
}

/** Part `index` of the prompt `key` held in `session`, waiting for a chat's text. */
export interface Hole {
  readonly session: SessionId
  readonly key: PromptKey
  readonly index: number
}

/** A chat resumed only to be read: who waits for it, its replay so far, what it is doing. */
export interface Peek {
  readonly holes: readonly Hole[]
  readonly updates: readonly Readonly<Record<string, unknown>>[]
  /** `replay_complete` came: the holes are filled. */
  readonly replayed: boolean
  /** `session/resume` answered: it can be closed. */
  readonly answered: boolean
  /** A turn runs or waits in it: it is left open. */
  readonly busy: boolean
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

/** A held prompt: its parts as they fill, and how many reads it still waits for. */
interface Held {
  readonly key: PromptKey
  readonly parts: readonly PromptPart[]
  readonly waiting: number
}

/** A question the daemon put to this client, by the id it gave the ask. */
export interface AskRef {
  /** The chat it is asked in; null for a question of a sign-in (`signIn`). */
  readonly session: SessionId | null
  /** The agent whose sign-in asks it; null for a chat's question. */
  readonly signIn: HarnessId | null
  /** The daemon's request's id, which `reply` and `refuse` answer. */
  readonly ask: RpcId
  readonly kind: AskKind
  readonly elicitation: string | null
}

export interface Conn {
  /** Restarts tried since the daemon last answered `initialize`. */
  readonly attempts: number
  /** A `timer` is armed to start it again. */
  readonly restarting: boolean
  /** `initialize` was answered on this process. */
  readonly greeted: boolean
  /** A process runs (spawned and not ended). */
  readonly alive: boolean
  /** The core killed it to start a new one: its end is expected, the new one starts at once. */
  readonly replacing: boolean
  /** The session list's cursor, for `sessions/since` after a restart. */
  readonly listCursor: string | null
  /** When `initialize` was last answered (ms), while it holds: a remote connection that held
   *  long enough starts its retries over (`recovery.ts`). */
  readonly greetedAt: number | null
  /** The retries a remote connection had climbed to when it was last greeted. */
  readonly climbed: number
  /** What a remote connection waits for before it is made again, besides a timer. */
  readonly awaiting: 'network' | 'token' | null
  /** Whether the host says the network is there. */
  readonly online: boolean
  /** When the current connection process started (ms), for handshake liveness bounds. */
  readonly spawnedAt: number | null
  /** Local restart backoff ran out: a later wake or network return may try again. */
  readonly exhausted: boolean
  /** When a doubted connection must have answered (`alive.ts`), or null while none is. */
  readonly doubted: number | null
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
  /** Chats resumed only to be read for a held prompt, by id. */
  readonly peeks: Readonly<Record<SessionId, Peek>>
  /** Undos written, waiting for their `written`. */
  readonly writes: Readonly<Record<number, FileChange>>
  /** The next number for an id the core makes (a notice's, a file read's, a review's). */
  readonly seq: number
  /** Whether the person is at the window (`term.looking`): a terminal shown here is in sight. */
  readonly looking: boolean
  /** In-flight scroll and resize coalescing per open terminal (`terminal-flow.ts`). */
  readonly termFlow: Readonly<Record<string, TermFlow>>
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
    echoes: {},
    sent: [],
    inFlight: false,
    cancelled: false,
    rushing: false,
    terminals: {},
    orphans: {},
    tails: {},
    patches: {},
    planId: null,
    marks: {},
    background: [],
    stoppable: {},
    held: null,
    said: null,
    replayBuffer: [],
    replayChildren: [],
    replayReset: false,
    chosenMode: null,
  }
}

/** The record without `key`. */
export function without<K extends PropertyKey, V>(
  record: Readonly<Record<K, V>>,
  key: K,
): Readonly<Record<K, V>> {
  const { [key]: _gone, ...rest } = record
  return rest as Readonly<Record<K, V>>
}
