/**
 * `session/update` folded into an open session: each update kind by its entry in one registry
 * (LS-TYPE-3), an unknown kind logged and skipped; an update a subagent made makes items marked
 * as that subagent's (`subagents.ts`). The cursor of every update is kept, so a restarted daemon
 * resumes after it. Older history is folded the same way into a scratch copy
 * whose items are then put before the others.
 */
import type { UpdateSessionNotification } from '@localix-ai/localixd-sdk'
import { isKnownSessionUpdate } from '@localix-ai/localixd-sdk'
import type { Item, SessionId, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import { FOLD_TEXT } from './fold-text.ts'
import { finalize, FOLD_TURN, UNDER_WAY } from './fold-turn.ts'
import type { Ctx, Fold, Folds, UpdateKind } from './fold-types.ts'
import { FOLD_META } from './session-meta.ts'
import type { BufferedUpdate, CoreState } from './state.ts'
import { newLive } from './state.ts'
import { chatOf, onChatMessage, onChildUpdate, onSubagentUpdate } from './child-sessions.ts'
import { markSubagent, subagentOf } from './subagents.ts'
import { FOLD_TERMINALS } from './terminals.ts'
import { FOLD_TOOLS } from './tools.ts'
import type { Tx } from './tx.ts'
import { begin, emit, liveOf, log, meta, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, metaOf, obj, sessionOf, str } from './wire.ts'
import { refreshWork } from './work.ts'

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
  const ctx: Ctx = { ...place, subagent: subagentOf(update) }
  const kind = knownTag(update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  if (kind) FOLDS[kind](tx, ctx, update)
  else
    log(tx, 'debug', `an update of an unknown kind '${str(update, 'sessionUpdate')}' was skipped`)
  markSubagent(tx, ctx, update)
}

/** The open chat whose buffered replay announced subagent session `id`, or null. */
function bufferedChatOf(state: CoreState, id: string): SessionId | null {
  for (const key of Object.keys(state.view.open)) {
    const chat = sessionId(key)
    if (chat && state.live[chat]?.replayChildren.includes(id)) return chat
  }
  return null
}

/** Holds one update during replay and records any subagent session it announces. */
function bufferUpdate(tx: Tx, session: SessionId, entry: BufferedUpdate): void {
  const kind = knownTag(entry.update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  const childId = kind === 'subagent_update' ? str(entry.update, 'sessionId') : null
  setLive(tx, session, (live) => ({
    replayBuffer: [...live.replayBuffer, entry],
    ...(childId !== null && !live.replayChildren.includes(childId)
      ? { replayChildren: [...live.replayChildren, childId] }
      : {}),
  }))
}

function replayEntry(scratch: Tx, session: SessionId, entry: BufferedUpdate): void {
  if (entry.subagent !== null) {
    onChildUpdate(
      scratch,
      {
        session,
        at: entry.at,
        cursor: entry.cursor,
        params: entry.params,
        subagent: entry.subagent,
      },
      entry.update,
    )
    return
  }
  foldOne(
    scratch,
    { session, at: entry.at, cursor: entry.cursor, params: entry.params },
    entry.update,
  )
  if (entry.cursor) setLive(scratch, session, () => ({ cursor: entry.cursor }))
}

export interface ReplayEnd {
  readonly update: Obj
  readonly at: number | null
  readonly cursor: string | null
  readonly params: Obj | null
}

function finishScratchReplay(scratch: Tx, session: SessionId, complete: ReplayEnd | null): void {
  if (complete) {
    FOLD_TURN.replay_complete(
      scratch,
      {
        session,
        at: complete.at,
        cursor: complete.cursor,
        params: complete.params,
        subagent: null,
      },
      complete.update,
    )
    if (complete.cursor) setLive(scratch, session, () => ({ cursor: complete.cursor }))
    return
  }
  setLive(scratch, session, (now) => ({ turnCursor: now.cursor ?? now.turnCursor }))
  meta(scratch, session, { open: 'live' })
  const currentTurn = scratch.state.view.open[session]?.turn.state
  if (currentTurn && !UNDER_WAY[currentTurn]) finalize(scratch, session, null)
}

function commitScratch(tx: Tx, scratch: Tx, session: SessionId): void {
  const nextLive = liveOf(scratch, session)
  tx.state = {
    ...tx.state,
    live: nextLive ? { ...tx.state.live, [session]: nextLive } : tx.state.live,
    asks: scratch.state.asks,
    calls: scratch.state.calls,
    peeks: scratch.state.peeks,
    seq: scratch.state.seq,
  }
  tx.effects.push(...scratch.effects)
  if (scratch.state.view.agents !== tx.state.view.agents) {
    emit(tx, { op: 'agents', agents: scratch.state.view.agents })
  }
  const finished = scratch.state.view.open[session]
  if (finished) emit(tx, { op: 'session.open', session: finished })
}

/** Blank copy of an open session for a gap replacement replay, keeping identity and metadata. */
function blankForReplay(view: SessionView): SessionView {
  return {
    ...view,
    items: [],
    asks: [],
    plan: [],
    subagents: [],
    background: [],
    suggestions: [],
    history: 'loading',
  }
}

/**
 * Folds every buffered replay update in one scratch pass and commits the finished session in a
 * single `session.open` op so the UI never sees historical updates stream in one by one.
 */
export function flushReplay(tx: Tx, session: SessionId, complete: ReplayEnd | null): void {
  const live = liveOf(tx, session)
  const current = tx.state.view.open[session]
  if (!live || !current) return
  const view = live.replayReset
    ? { ...tx.state.view, open: { ...tx.state.view.open, [session]: blankForReplay(current) } }
    : tx.state.view
  const scratch = begin(
    {
      ...tx.state,
      view,
      live: {
        ...tx.state.live,
        [session]: { ...live, replayBuffer: [], replayChildren: [], replayReset: false },
      },
    },
    tx.now,
  )
  for (const entry of live.replayBuffer) replayEntry(scratch, session, entry)
  finishScratchReplay(scratch, session, complete)
  refreshWork(scratch)
  commitScratch(tx, scratch, session)
}

function handleChildUpdate(tx: Tx, chat: SessionId, entry: BufferedUpdate): void {
  const chatView = tx.state.view.open[chat]
  if (chatView && chatView.open !== 'live') {
    bufferUpdate(tx, chat, entry)
    return
  }
  onChildUpdate(
    tx,
    { session: chat, at: entry.at, cursor: null, params: entry.params, subagent: entry.subagent },
    entry.update,
  )
}

function handleReplayUpdate(
  tx: Tx,
  session: SessionId,
  view: SessionView,
  entry: BufferedUpdate,
): void {
  const kind = knownTag(entry.update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  if (kind === 'replay_complete') {
    flushReplay(tx, session, {
      update: entry.update,
      at: entry.at,
      cursor: entry.cursor,
      params: entry.params,
    })
    return
  }
  if (view.open === 'opening') meta(tx, session, { open: 'replaying' })
  bufferUpdate(tx, session, entry)
}

export function onSessionUpdate(tx: Tx, params: UpdateSessionNotification): void {
  const body = obj(params)
  const session = sessionOf(body)
  const update = child(body, 'update')
  const view = session ? tx.state.view.open[session] : undefined
  const at = metaOf('UpdateSessionNotification', body, 'ai.localix/at')
  const chat =
    session && !view ? (chatOf(tx.state, session) ?? bufferedChatOf(tx.state, session)) : null
  if (session && update && chat) {
    return handleChildUpdate(tx, chat, {
      update,
      at,
      cursor: null,
      params: body,
      subagent: session,
    })
  }
  if (!session || !update || !view) {
    return log(tx, 'debug', `an update for a session not open here (${session ?? '?'})`)
  }
  const cursor = metaOf('UpdateSessionNotification', body, 'ai.localix/cursor')
  if (view.open !== 'live') {
    return handleReplayUpdate(tx, session, view, {
      update,
      at,
      cursor,
      params: body,
      subagent: null,
    })
  }
  foldOne(tx, { session, at, cursor, params: body }, update)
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
    foldOne(scratch, { session: id, at: null, cursor: null, params: null }, update)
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
