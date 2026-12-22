/**
 * A session's transcript as the ui draws it: what the person said, what the agent said and
 * thought, the tools it ran with their diffs and terminals, notices. The wire's many update kinds
 * fold into these few items in the core; the ui never sees ACP.
 *
 * Every closed set is one `as const` array and its union (LS-TYPE-4); a union is told apart by its
 * `kind` through a registry typed over it, never a string comparison (LS-TYPE-3).
 */
import type { Lines } from './context.ts'
import type { ItemId } from './brand.ts'

export const ITEM_KINDS = ['user', 'text', 'thought', 'tool', 'notice', 'compaction'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export const PART_KINDS = ['text', 'file', 'folder', 'snippet', 'context', 'image'] as const
export const CONTEXT_SOURCES = [
  'problems',
  'terminal',
  'changes',
  'commit',
  'branch',
  'session',
  'issue',
  'pull',
  'page',
  'element',
  'card',
] as const
/** Where a `context` part's text came from. */
export type ContextSource = (typeof CONTEXT_SOURCES)[number]

/**
 * One part of what the person sent, as the agent gets it: text; a file or folder the agent reads
 * itself; a `snippet`, lines of a file with their text as they were at send (a selection, a
 * symbol); a `context` text the editor gathered (problems, a terminal's output, a diff); an image.
 * The host makes these from the page's `DraftPart`s when a prompt is sent.
 */
export type PromptPart =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'file'
      /** Absolute path. */
      readonly path: string
      /** 1-based, inclusive; null for the whole file. */
      readonly lines: Lines | null
    }
  | { readonly kind: 'folder'; readonly path: string }
  | {
      readonly kind: 'snippet'
      readonly path: string
      readonly lines: Lines
      readonly text: string
      /** What the chip says: `name.ts:3-9`, or a symbol's name. */
      readonly label: string
    }
  | {
      readonly kind: 'context'
      readonly source: ContextSource
      /** What the chip says: "Problems in app.ts", "Terminal: zsh", "Changes in shop". */
      readonly label: string
      readonly text: string
      /**
       * What the chip points at, where it is kept. A `session` part names the chat's id and comes
       * from the host with empty text; the core fills it from that chat's transcript before the
       * prompt goes out. A `page` part keeps the page's address, which its chip opens later, also
       * in a chat read back from its agent. Null for every other source.
       */
      readonly ref: string | null
    }
  | {
      readonly kind: 'image'
      readonly mime: string
      /** Base64, without a `data:` prefix. */
      readonly data: string
      readonly name: string | null
    }

export const ECHOES = ['sent', 'confirmed'] as const
/** `sent`: shown as the person sent it; `confirmed`: the agent echoed it back. */
export type Echo = (typeof ECHOES)[number]

export interface UserItem {
  readonly kind: 'user'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly parts: readonly PromptPart[]
  /** Milliseconds since the epoch, as the daemon stamped it; null when replayed without one. */
  readonly at: number | null
  readonly echo: Echo
}

/** The agent's answer, Markdown, drawn by flowdown while it streams. */
export interface TextItem {
  readonly kind: 'text'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly markdown: string
  readonly streaming: boolean
}

export interface ThoughtItem {
  readonly kind: 'thought'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly markdown: string
  readonly streaming: boolean
  readonly startedAt: number | null
  readonly endedAt: number | null
}

export const TOOL_KINDS = [
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'switch_mode',
  'other',
] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

export const TOOL_STATUSES = [
  'pending',
  'running',
  'paused',
  'completed',
  'failed',
  'cancelled',
] as const
export type ToolStatus = (typeof TOOL_STATUSES)[number]

export const DIFF_OPS = ['add', 'delete', 'modify', 'move', 'copy'] as const
export type DiffOp = (typeof DIFF_OPS)[number]

export const LINE_KINDS = ['context', 'added', 'removed'] as const
export type LineKind = (typeof LINE_KINDS)[number]

export interface DiffLine {
  readonly kind: LineKind
  readonly text: string
  /** Line numbers in the old and new file; null on the side the line is not in. */
  readonly old: number | null
  readonly new: number | null
}

export interface DiffHunk {
  /** `@@ -a,b +c,d @@ …` as the patch has it. */
  readonly header: string
  readonly lines: readonly DiffLine[]
}

export interface DiffFile {
  /** Absolute path the change lands at. */
  readonly path: string
  /** Where it came from, for a move or a copy. */
  readonly from: string | null
  readonly op: DiffOp
  readonly added: number
  readonly removed: number
  /** Empty when the agent sent no patch text: then only the files are known. */
  readonly hunks: readonly DiffHunk[]
}

export const BODY_KINDS = ['text', 'diff', 'terminal', 'image'] as const
/** What a tool call shows when opened. */
export type ToolBody =
  | { readonly kind: 'text'; readonly markdown: string }
  | { readonly kind: 'diff'; readonly files: readonly DiffFile[] }
  | {
      readonly kind: 'terminal'
      readonly terminal: string
      readonly command: string | null
      readonly cwd: string | null
      /** The output so far, with ANSI sequences as they came; the ui renders them. */
      readonly output: string
      readonly exit: { readonly code: number | null; readonly signal: string | null } | null
    }
  | {
      readonly kind: 'image'
      readonly mime: string
      /** Base64, without a `data:` prefix. */
      readonly data: string
    }

export interface ToolLocation {
  readonly path: string
  /** 1-based; null for the whole file. */
  readonly line: number | null
}

export const TOOL_RESTS = ['here', 'away', 'loading', 'failed', 'gone'] as const
/**
 * Where the heavy parts of a call are (its pictures, its long output): all of it `here`; `away`,
 * still with the daemon and read when the call is opened, `loading` then, `failed` when that did
 * not come; or `gone`, kept by the daemon no more.
 */
export type ToolRest = (typeof TOOL_RESTS)[number]

export interface ToolItem {
  readonly kind: 'tool'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly title: string
  readonly tool: ToolKind
  readonly status: ToolStatus
  readonly body: readonly ToolBody[]
  readonly locations: readonly ToolLocation[]
  /** The raw input, pretty JSON, cut to a bound by the core; null when none came. */
  readonly input: string | null
  readonly output: string | null
  readonly cancellable: boolean
  readonly rest: ToolRest
  /** The tool call this one runs under (a subagent's), when the agent says so. */
  readonly parent: ItemId | null
  readonly startedAt: number | null
  readonly endedAt: number | null
}

export const NOTICE_LEVELS = ['info', 'warning', 'error'] as const
export type NoticeLevel = (typeof NOTICE_LEVELS)[number]

export interface NoticeItem {
  readonly kind: 'notice'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly level: NoticeLevel
  readonly text: string
  /**
   * The parts of the person's message the agent did not take, when this notice says so: the ui
   * offers Retry once, while it is the last thing in the chat and no turn runs. Null otherwise.
   */
  readonly retry: readonly PromptPart[] | null
}

/** The agent compacted its context; the summary it wrote, as it streams. */
export interface CompactionItem {
  readonly kind: 'compaction'
  readonly id: ItemId
  /** The subagent that made it: its launching tool call's id; null for the session's own. */
  readonly subagent: string | null
  readonly markdown: string
  readonly streaming: boolean
}

export type Item = UserItem | TextItem | ThoughtItem | ToolItem | NoticeItem | CompactionItem

/** The kinds whose text grows by appends while they stream (`item.append`). */
export const STREAMING_KINDS = ['text', 'thought', 'compaction'] as const
export type StreamingKind = (typeof STREAMING_KINDS)[number]
