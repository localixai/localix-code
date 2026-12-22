/**
 * `session/update` folded into an open session: each update kind by its entry in one registry
 * (LS-TYPE-3), an unknown kind logged and skipped; an update a subagent made makes items marked
 * as that subagent's (`subagents.ts`). The cursor of every update is kept, so a restarted daemon
 * resumes after it. A page of history (`page.ts`) and older history are folded the same way, into a
 * copy whose items then take the chat's place or go before them.
 */
import type { UpdateSessionNotification } from '@localix-ai/localixd-sdk'
import { isKnownSessionUpdate } from '@localix-ai/localixd-sdk'
import type { Item, SessionId, SessionView } from '@localix-code/contracts'

import { FOLD_TEXT } from './fold-text.ts'
import { finalize, FOLD_TURN } from './fold-turn.ts'
import type { Ctx, Fold, Folds, UpdateKind } from './fold-types.ts'
import { FOLD_META } from './session-meta.ts'
import { newLive } from './state.ts'
import { chatOf, onChatMessage, onChildUpdate, onSubagentUpdate } from './child-sessions.ts'
import { markSubagent, subagentMark } from './subagents.ts'
import { FOLD_TERMINALS } from './terminals.ts'
import { FOLD_TOOLS } from './tools.ts'
import type { Tx } from './tx.ts'
import { begin, keepCursor, liveOf, log, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, metaOf, obj, sessionOf, str } from './wire.ts'

const QUIETLY: Fold = () => undefined

/**
 * Update kinds that are acknowledged and not shown (a subagent's are marked after every fold); a
 * message between the chat and a subagent session is that subagent's report or nothing.
 */
const QUIET: Folds<'cursor_update' | 'session_message' | 'session_message_chunk'> = {
  cursor_update: QUIETLY,
  session_message: onChatMessage,
  session_message_chunk: QUIETLY,
}

/** Every kind the SDK knows has its fold, or this does not compile. */
const FOLDS: Folds<UpdateKind> = {
  ...FOLD_TEXT,
  ...FOLD_TURN,
  ...FOLD_TOOLS,
  ...FOLD_TERMINALS,
  ...FOLD_META,
  ...QUIET,
  subagent_update: onSubagentUpdate,
}

type Place = Omit<Ctx, 'subagent'>

/** One update folded, as made by the subagent its own `_meta` names, and its marks kept. */
function foldOne(tx: Tx, place: Place, update: Obj): void {
  const marker = subagentMark(update)
  const ctx: Ctx = { ...place, subagent: marker?.parent ?? null }
  const kind = knownTag(update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  if (kind) FOLDS[kind](tx, ctx, update)
  else
    log(tx, 'debug', `an update of an unknown kind '${str(update, 'sessionUpdate')}' was skipped`)
  if (marker) markSubagent(tx, ctx, update, marker)
}

/**
 * A `session/update` of an open chat, or of a subagent session one of them started, folded as
 * it comes (its history came whole in the page the chat was opened with, `page.ts`).
 */
export function onSessionUpdate(tx: Tx, params: UpdateSessionNotification): void {
  const body = obj(params)
  const session = sessionOf(body)
  const update = child(body, 'update')
  const view = session ? tx.state.view.open[session] : undefined
  const at = metaOf('UpdateSessionNotification', body, 'ai.localix/at')
  const chat = session && !view ? chatOf(tx.state, session) : null
  if (session && update && chat) {
    const place = { session: chat, at, cursor: null, subagent: session }
    return onChildUpdate(tx, place, update)
  }
  if (!session || !update || !view) {
    return log(tx, 'debug', `an update for a session not open here (${session ?? '?'})`)
  }
  const cursor = metaOf('UpdateSessionNotification', body, 'ai.localix/cursor')
  foldOne(tx, { session, at, cursor }, update)
  if (cursor) keepCursor(tx, session, cursor)
}

/**
 * The subagent's session an update of older history is of (`ai.localix/session`), which its page
 * gives without its notification; null for the chat's own. Every update kind carries it, each read
 * by the same decoder in the SDK, so it is read as a `ToolCallUpdate`'s.
 */
const olderOf = (update: Obj): string | null =>
  metaOf('ToolCallUpdate', update, 'ai.localix/session')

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
    const place = { session: id, at: null, cursor: null }
    const subagent = olderOf(update)
    if (subagent === null) foldOne(scratch, place, update)
    else onChildUpdate(scratch, { ...place, subagent }, update)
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
