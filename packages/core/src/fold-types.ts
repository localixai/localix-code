/**
 * What every fold of a `session/update` is given: the session, when the daemon saw the update,
 * its cursor and the notification's params (whose `_meta` carries `ai.localix/history` on a
 * `replay_complete`), and the update kinds: every one the SDK knows (`KnownSessionUpdate`), the
 * closed set the registry of folds is typed over.
 */
import type { KnownSessionUpdate } from '@localix-ai/localixd-sdk'
import type { SessionId } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import type { Obj } from './wire.ts'

export interface Ctx {
  readonly session: SessionId
  /** `ai.localix/at`, ms since the epoch; null for history read without one. */
  readonly at: number | null
  readonly cursor: string | null
  /** The `session/update` params, a `UpdateSessionNotification`; null for history read apart. */
  readonly params: Obj | null
  /** The subagent that made the update (its launching call's id); null for the session's own. */
  readonly subagent: string | null
}

/** One update kind folded into the session's view and the core's own state. */
export type Fold = (tx: Tx, ctx: Ctx, update: Obj) => void

/** Every update kind the SDK knows; one added later is logged and skipped. */
export type UpdateKind = KnownSessionUpdate['sessionUpdate']

/** The folds of some update kinds; together they cover `UpdateKind` (checked in `fold.ts`). */
export type Folds<K extends UpdateKind> = { readonly [P in K]: Fold }
