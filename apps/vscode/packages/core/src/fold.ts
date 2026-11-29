/**
 * `session/update` folded into an open session: each update kind by its entry in one registry
 * (LS-TYPE-3), an unknown kind logged and skipped; an update a subagent made makes items marked
 * as that subagent's (`subagents.ts`). The cursor of every update is kept, so a restarted daemon
 * resumes after it. Older history is folded the same way into a scratch copy
 * whose items are then put before the others.
 */
import type { Item, SessionId, SessionView } from '@localix-acp/contracts'

import { FOLD_TEXT } from './fold-text.ts'
import { finalize, FOLD_TURN } from './fold-turn.ts'
import type { Ctx, Fold, Folds, UpdateKind } from './fold-types.ts'
import { FOLD_META } from './session-meta.ts'
import { newLive } from './state.ts'
import { markSubagent, subagentOf } from './subagents.ts'
import { FOLD_TERMINALS } from './terminals.ts'
import { FOLD_TOOLS } from './tools.ts'
import type { Tx } from './tx.ts'
import { begin, liveOf, log, meta, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, num, obj, sessionOf, str } from './wire.ts'

/** Update kinds that are acknowledged and not shown. */
const QUIET = ['cursor_update', 'subagent_update', 'session_message', 'session_message_chunk']

/** Every kind in `UPDATE_KINDS` has its fold, or this does not compile. */
const FOLDS: Folds<UpdateKind> = {
  ...FOLD_TEXT,
  ...FOLD_TURN,
  ...FOLD_TOOLS,
  ...FOLD_TERMINALS,
  ...FOLD_META,
}
const BY_NAME: Readonly<Record<string, Fold>> = FOLDS

type Place = Omit<Ctx, 'subagent'>

/** One update folded, as made by the subagent its own `_meta` names, and its marks kept. */
function foldOne(tx: Tx, place: Place, update: Obj): void {
  const ctx: Ctx = { ...place, subagent: subagentOf(update) }
  const kind = str(update, 'sessionUpdate') ?? ''
  const fold = Object.hasOwn(BY_NAME, kind) ? BY_NAME[kind] : undefined
  if (fold) fold(tx, ctx, update)
  else if (!QUIET.includes(kind)) {
    log(tx, 'debug', `an update of an unknown kind '${kind}' was skipped`)
  }
  markSubagent(tx, ctx, update)
}

export function onSessionUpdate(tx: Tx, params: unknown): void {
  const body = obj(params)
  const session = sessionOf(body)
  const update = child(body, 'update')
  const view = session ? tx.state.view.open[session] : undefined
  if (!session || !update || !view) {
    return log(tx, 'debug', `an update for a session not open here (${session ?? '?'})`)
  }
  const paramsMeta = child(body, '_meta')
  const cursor = str(paramsMeta, 'ai.localix/cursor')
  if (view.open === 'opening') meta(tx, session, { open: 'replaying' })
  foldOne(tx, { session, at: num(paramsMeta, 'ai.localix/at'), cursor, meta: paramsMeta }, update)
  if (cursor) setLive(tx, session, () => ({ cursor }))
}

/** Updates folded on their own into a copy of `base`: its items, and the scratch's state. */
function foldScratch(tx: Tx, base: SessionView, updates: readonly Obj[]): Tx {
  const id = base.id
  const open = { ...tx.state.view.open, [id]: { ...base, items: [] } }
  const live = tx.state.live[id] ?? newLive(base.cwd)
  const scratch = begin(
    { ...tx.state, view: { ...tx.state.view, open }, live: { ...tx.state.live, [id]: live } },
    tx.now,
  )
  for (const update of updates) {
    foldOne(scratch, { session: id, at: null, cursor: null, meta: null }, update)
  }
  finalize(scratch, id, null)
  tx.state = { ...tx.state, seq: scratch.state.seq }
  return scratch
}

/**
 * Older updates folded on their own: the items they make, for `items.prepend`. Only the items
 * and the patches their tools carry are kept; turns, plans and the queue are today's, not theirs.
 */
export function foldInto(tx: Tx, id: SessionId, updates: readonly Obj[]): readonly Item[] {
  const view = tx.state.view.open[id]
  if (!view) return []
  const scratch = foldScratch(tx, view, updates)
  const older = liveOf(scratch, id)
  setLive(tx, id, (live) => ({
    patches: { ...older?.patches, ...live.patches },
    marks: { ...older?.marks, ...live.marks },
  }))
  return scratch.state.view.open[id]?.items ?? []
}

/** Updates of a chat not open here folded into a blank one (`base`): only its items are kept. */
export function foldApart(tx: Tx, base: SessionView, updates: readonly Obj[]): readonly Item[] {
  return foldScratch(tx, base, updates).state.view.open[base.id]?.items ?? []
}
