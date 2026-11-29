/**
 * What every fold of a `session/update` is given: the session, when the daemon saw the update,
 * its cursor and the params' `_meta` (where `replay_complete` carries `ai.localix/history`), and
 * the update kinds the core folds, one closed set its registry is typed over.
 */
import type { SessionId } from '@localix-acp/contracts'

import type { Tx } from './tx.ts'
import type { Obj } from './wire.ts'

export interface Ctx {
  readonly session: SessionId
  /** `ai.localix/at`, ms since the epoch; null for history read without one. */
  readonly at: number | null
  readonly cursor: string | null
  readonly meta: Obj | null
  /** The subagent that made the update (its launching call's id); null for the session's own. */
  readonly subagent: string | null
}

/** One update kind folded into the session's view and the core's own state. */
export type Fold = (tx: Tx, ctx: Ctx, update: Obj) => void

const UPDATE_KINDS = [
  'user_message_chunk',
  'user_message',
  'agent_message_chunk',
  'agent_message',
  'agent_thought_chunk',
  'agent_thought',
  'state_update',
  'replay_complete',
  'tool_call_update',
  'tool_call_content_chunk',
  'terminal_update',
  'terminal_output_chunk',
  'plan_update',
  'plan_removed',
  'available_commands_update',
  'config_option_update',
  'session_info_update',
  'usage_update',
  'notice',
  'compaction_update',
  'compaction_summary_chunk',
  'prompt_suggestions_update',
] as const
export type UpdateKind = (typeof UPDATE_KINDS)[number]

/** The folds of some update kinds; together they cover `UpdateKind` (checked in `fold.ts`). */
export type Folds<K extends UpdateKind> = { readonly [P in K]: Fold }
