/**
 * A session as the ui sees it, open or only listed: its turn, the questions waiting for the
 * person, the options it can be set to, the commands it offers, its plan and usage, the prompts
 * queued behind a running turn, and the transcript (`transcript.ts`).
 */
import type { AskId, HarnessId, ItemId, PromptKey, SessionId } from './brand.ts'
import type { Item, PromptPart } from './transcript.ts'

export const TURN_STATES = ['idle', 'running', 'waiting'] as const
/** `waiting`: a question to the person is open. */
export type TurnState = (typeof TURN_STATES)[number]

export interface HarnessRef {
  readonly id: HarnessId
  readonly name: string
}

/** An app of the person's a session was begun in, by the system's own id for it. */
export interface AppRef {
  readonly id: string
  readonly name: string
}

/** One line of the session list: a session made through Localix (localixd lists no other,
 *  LXD-051). */

export interface SessionRow {
  readonly id: SessionId
  readonly title: string
  readonly cwd: string
  readonly harness: HarnessRef | null
  /** The app the person asks it from (the small window); absent for a session of Localix Code's own. */
  readonly app?: AppRef
  readonly turn: TurnState
  /** Why its last turn ended (`TurnView.stopReason`); absent while one runs or when not known. */
  readonly stopReason?: string
  /** When its last message came, ms since the epoch: the time a row shows. */
  readonly updatedAt: number
  /** When the person last wrote in it, else when it was made, ms since the epoch: the list's
   *  order and its days, so a row moves only when the person writes (`ai.localix/times`). */
  readonly orderAt: number
  /** When it was made, ms since the epoch; null where localixd does not know. */
  readonly createdAt: number | null
}

export interface TurnView {
  readonly state: TurnState
  /**
   * When the turn started (kept while it goes between running and waiting), or when it ended;
   * ms since the epoch, null when unknown.
   */
  readonly since: number | null
  /** Why the last turn ended (`end_turn`, `cancelled`, `max_tokens`…); null while one runs. */
  readonly stopReason: string | null
}

export const CHOICES = ['allow_once', 'allow_always', 'reject_once', 'reject_always'] as const
export type Choice = (typeof CHOICES)[number]

export const ASK_KINDS = ['permission', 'form', 'link'] as const
export type AskKind = (typeof ASK_KINDS)[number]

/** `choice` takes one of its values; `choices` takes several (a multi-select). */
export const FIELD_TYPES = ['string', 'number', 'integer', 'boolean', 'choice', 'choices'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

/** One value a `choice` or `choices` field takes: its label and what it means, when said. */
export interface FieldChoice {
  readonly value: string
  readonly label: string
  readonly description: string | null
}

/** A value a form's field holds: several strings for `choices`. */
export type FieldValue = string | number | boolean | readonly string[]

export interface FormField {
  readonly name: string
  readonly title: string
  readonly description: string | null
  readonly type: FieldType
  readonly required: boolean
  /** A secret the agent asks (a key, a password): typed hidden, never kept by the page. */
  readonly secret: boolean
  readonly choices: readonly FieldChoice[]
  readonly initial: FieldValue | null
}

/** A question the agent put to the person, through the daemon; first answer wins. */
export type Ask =
  | {
      readonly kind: 'permission'
      readonly id: AskId
      readonly title: string
      /** The tool call it is about; its diff can be reviewed before answering. */
      readonly tool: ItemId | null
      readonly options: readonly {
        readonly id: string
        readonly name: string
        readonly choice: Choice
      }[]
    }
  | {
      readonly kind: 'form'
      readonly id: AskId
      readonly message: string
      readonly fields: readonly FormField[]
    }
  | { readonly kind: 'link'; readonly id: AskId; readonly message: string; readonly url: string }

export interface Choices {
  /** A group of values, a harness's models in the daemon's model select. */
  readonly groups: readonly {
    readonly id: string | null
    readonly name: string | null
    readonly values: readonly {
      readonly value: string
      readonly name: string
      readonly description: string | null
      /**
       * The provider serving it, for a harness that groups its own models (Localix CLI): the
       * group's name and the model's own name. Null when the harness does not say.
       */
      readonly provider: { readonly name: string; readonly model: string } | null
    }[]
  }[]
}

/** A session config option (model, mode, reasoning…), as the agent offers it. */
export type OptionView =
  | {
      readonly kind: 'select'
      readonly id: string
      readonly name: string
      /** `model`, `mode`, `thought_level`… or null; the ui places the known ones. */
      readonly category: string | null
      readonly value: string
      readonly choices: Choices
    }
  | {
      readonly kind: 'boolean'
      readonly id: string
      readonly name: string
      readonly category: string | null
      readonly value: boolean
    }

export interface CommandView {
  readonly name: string
  readonly description: string
  /** What to type after it, when the agent says. */
  readonly hint: string | null
  readonly skill: boolean
}

export const PLAN_STATUSES = ['pending', 'in_progress', 'completed'] as const
export type PlanStatus = (typeof PLAN_STATUSES)[number]

export interface PlanEntryView {
  readonly text: string
  readonly status: PlanStatus
  readonly priority: 'high' | 'medium' | 'low'
}

/** Tokens one turn took, as the agent's answer to the prompt says (ACP `Usage`). */
export interface TokenUsage {
  readonly total: number
  readonly input: number
  readonly output: number
  readonly thought: number | null
  readonly cachedRead: number | null
  readonly cachedWrite: number | null
}

/**
 * What a session uses: the context window filled (`usage_update`), the session's cost so far as
 * the agent counts it, the last turn's tokens, and the tokens of the turns seen here (since the
 * chat was opened in this window, not its whole life: `turns` says how many).
 */
export interface UsageView {
  readonly contextUsed: number | null
  readonly contextSize: number | null
  readonly cost: { readonly amount: number; readonly currency: string } | null
  readonly lastTurn: TokenUsage | null
  readonly seen: { readonly tokens: TokenUsage; readonly turns: number } | null
}

export const HISTORY_STATES = ['complete', 'more', 'loading', 'cut'] as const
/** Whether older turns can be read (`more`), are being read, or are all here. */
export type HistoryState = (typeof HISTORY_STATES)[number]

export const QUEUED_STATES = ['waiting', 'unsure', 'putting'] as const
/**
 * Where a queued prompt stands: it waits in localixd; it may have been sent already, localixd or
 * the agent having ended as it went; or it is on its way to localixd, which has not said it has it.
 */
export type QueuedState = (typeof QUEUED_STATES)[number]

/** A prompt the person sent while a turn ran, as localixd keeps it: sent when the turn ends. */
export interface QueuedPrompt {
  readonly key: PromptKey
  /** Without its heavy parts: a long text's beginning, a picture with no data. */
  readonly parts: readonly PromptPart[]
  readonly state: QueuedState
  /** Whether all it carries can come back into the field to be edited. */
  readonly editable: boolean
}

export const HELD_REASONS = ['cancelled', 'error', 'restarted'] as const
/** Why a queue waits for the person: they stopped the turn, it failed, or localixd was started again. */
export type HeldReason = (typeof HELD_REASONS)[number]

export const OPEN_STATES = ['opening', 'live'] as const
export type OpenState = (typeof OPEN_STATES)[number]

export interface SessionView {
  readonly id: SessionId
  readonly title: string
  readonly cwd: string
  readonly harness: HarnessRef | null
  readonly open: OpenState
  readonly turn: TurnView
  readonly items: readonly Item[]
  readonly asks: readonly Ask[]
  readonly options: readonly OptionView[]
  readonly commands: readonly CommandView[]
  readonly plan: readonly PlanEntryView[]
  readonly usage: UsageView | null
  readonly history: HistoryState
  readonly queue: readonly QueuedPrompt[]
  /** Why the queue waits for the person; null when its next prompt goes by itself. */
  readonly queueHeld: HeldReason | null
  readonly suggestions: readonly string[]
  readonly subagents: readonly SubagentView[]
  readonly background: readonly BackgroundWork[]
}

export const SUBAGENT_PHASES = ['running', 'waiting', 'done', 'failed', 'stopped'] as const
/** Where a subagent stands, from its launching call: `waiting` while it or a step asks. */
export type SubagentPhase = (typeof SUBAGENT_PHASES)[number]

/**
 * How a subagent is stopped: its launching tool call cancelled (`call`), its own session
 * cancelled (`session`, an ACP v2 subagent session that allows it), or not at all (`none`).
 */
export const SUBAGENT_STOPS = ['call', 'session', 'none'] as const
export type SubagentStop = (typeof SUBAGENT_STOPS)[number]

/**
 * A subagent the agent ran in this session (`ai.localix/subagent`): launched by a tool call
 * (`id` is that call's id), its own steps are the session's items whose `subagent` is `id`, its
 * `report` what it handed back. `parent`: the subagent that launched it, for nested ones.
 */
export interface SubagentView {
  readonly id: string
  readonly name: string | null
  readonly title: string
  readonly phase: SubagentPhase
  readonly background: boolean
  readonly parent: string | null
  /** Ms since the epoch; null when not seen. */
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly report: string | null
  readonly stop: SubagentStop
}

export const BACKGROUND_KINDS = ['tool', 'terminal', 'subagent'] as const
export type BackgroundKind = (typeof BACKGROUND_KINDS)[number]

/**
 * Work the agent keeps running after its turn (ACP v2 `state_update.background`, replaced whole
 * by each update; a terminal that exited ends): what it runs, the last line it printed, and
 * whether the harness lets it be stopped alone (`tool_call/cancel`, `terminal/cancel`).
 */
export interface BackgroundWork {
  readonly kind: BackgroundKind
  /** The tool call, terminal or subagent id. */
  readonly id: string
  /** The tool call that shows it, when one does (open it, its output). */
  readonly tool: string | null
  readonly title: string
  readonly lastLine: string | null
  readonly stoppable: boolean
  readonly startedAt: number | null
}

/** The parts of a session the core changes without touching its items. */
export type SessionMeta = Omit<SessionView, 'id' | 'items'>
