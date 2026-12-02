/**
 * Subagents that run as their own ACP v2 sessions. A `subagent_update` on an open chat, or on
 * the session of one of its subagents, announces a child session: its title, its role (shown as
 * its name), whether `session/cancel` stops it alone, its state. The child's own updates are
 * folded into the chat as that subagent's items; its state moves only the subagent, never the
 * chat's turn; its task and its report are the `session_message`s between it and its parent,
 * each taken from the child's own copy (the parent gets one too). The chat a child belongs to is
 * the open session whose marks hold it.
 */
import type { SessionId, SubagentPhase } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { isKnownSessionUpdate } from '@localix-ai/localixd-sdk'

import { FOLD_TEXT } from './fold-text.ts'
import type { Ctx, Fold, Folds, UpdateKind } from './fold-types.ts'
import type { ChildSession, CoreState, Live, SubagentMark } from './state.ts'
import { FOLD_TERMINALS } from './terminals.ts'
import { FOLD_TOOLS } from './tools.ts'
import type { Tx } from './tx.ts'
import { log, setLive, tell } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, list, str } from './wire.ts'

/** The open chat the subagent session `id` belongs to, or null. */
export function chatOf(state: CoreState, id: string): SessionId | null {
  for (const key of Object.keys(state.view.open)) {
    const chat = sessionId(key)
    if (chat && state.live[chat]?.marks[id]?.session) return chat
  }
  return null
}

const ENDED_BY: Readonly<Record<string, SubagentPhase>> = {
  end_turn: 'done',
  cancelled: 'stopped',
  refusal: 'failed',
  max_tokens: 'failed',
  max_turn_requests: 'failed',
  error: 'failed',
}

const ENDS: { readonly [K in SubagentPhase]: boolean } = {
  running: false,
  waiting: false,
  done: true,
  failed: true,
  stopped: true,
}

/** The phase a state names; an idle one ends by its stop reason, `done` when it gives none. */
const STATES: Readonly<Record<string, (state: Obj) => SubagentPhase>> = {
  running: () => 'running',
  requires_action: () => 'waiting',
  idle: (state) => ENDED_BY[str(state, 'stopReason') ?? ''] ?? 'done',
}

const BLANK: ChildSession = { title: null, phase: 'running', endedAt: null, cancel: false }

/** A `StateUpdate` applied: `unknown`, or a state not known yet, leaves the phase as it was. */
function moved(prior: ChildSession, state: Obj, at: number | null): ChildSession {
  const phase = STATES[str(state, 'state') ?? '']?.(state)
  if (phase === undefined) return prior
  const ended = ENDS[phase] ? (ENDS[prior.phase] ? prior.endedAt : at) : null
  return { ...prior, phase, endedAt: ended }
}

/** A nullable field of an upsert: omitted keeps it, `null` clears it. */
function kept(update: Obj, key: string, prior: string | null): string | null {
  return key in update ? str(update, key) : prior
}

/** The child's own fields of a `subagent_update`, each kept when the upsert omits it. */
function childOf(was: ChildSession, update: Obj, at: number | null): ChildSession {
  const state = child(update, 'state')
  const capabilities = 'capabilities' in update ? child(update, 'capabilities') : undefined
  const session: ChildSession = {
    title: kept(update, 'title', was.title),
    phase: was.phase,
    endedAt: was.endedAt,
    cancel: capabilities === undefined ? was.cancel : child(capabilities, 'cancel') !== null,
  }
  return state ? moved(session, state, at) : session
}

function announced(prior: SubagentMark | undefined, update: Obj, ctx: Ctx): SubagentMark {
  return {
    name: kept(update, 'description', prior?.name ?? null),
    background: prior?.background ?? false,
    parent: prior?.parent ?? ctx.subagent,
    report: prior?.report ?? null,
    startedAt: prior?.startedAt ?? ctx.at,
    session: childOf(prior?.session ?? BLANK, update, ctx.at),
  }
}

/** `subagent_update`: a child session announced or changed, as a subagent of `ctx.subagent`. */
export const onSubagentUpdate: Fold = (tx, ctx, update) => {
  const id = str(update, 'sessionId')
  if (id === null) return
  setLive(tx, ctx.session, (live) => ({
    marks: { ...live.marks, [id]: announced(live.marks[id], update, ctx) },
  }))
}

function changeMark(tx: Tx, ctx: Ctx, change: (mark: SubagentMark) => SubagentMark): void {
  const id = ctx.subagent
  if (id === null) return
  setLive(tx, ctx.session, (live) => {
    const mark = live.marks[id]
    return mark ? { marks: { ...live.marks, [id]: change(mark) } } : {}
  })
}

const onChildState: Fold = (tx, ctx, update) =>
  changeMark(tx, ctx, (mark) => ({
    ...mark,
    session: moved(mark.session ?? BLANK, update, ctx.at),
  }))

function childrenOf(live: Live | undefined, parent: string): ReadonlySet<string> {
  const marks = Object.entries(live?.marks ?? {})
  return new Set(marks.flatMap(([id, mark]) => (mark.parent === parent ? [id] : [])))
}

/**
 * A message on a child's own session: to it from its parent is its task (its first item), from
 * it to its parent is its report. One between it and a child of its own is that child's.
 */
const onChildMessage: Fold = (tx, ctx, update) => {
  const self = ctx.subagent
  if (self === null) return
  const from = str(update, 'senderSessionId')
  const to = str(update, 'recipientSessionId')
  const kids = childrenOf(tx.state.live[ctx.session], self)
  if (to === self && !(from !== null && kids.has(from))) {
    const task = { sessionUpdate: 'user_message', messageId: update['messageId'] }
    return FOLD_TEXT.user_message(tx, ctx, { ...task, content: update['content'] })
  }
  if (from !== self || (to !== null && kids.has(to))) return
  const text = list(update, 'content').flatMap((block) => str(block, 'text') ?? [])
  changeMark(tx, ctx, (mark) => ({ ...mark, report: text.join('\n') || mark.report }))
}

/**
 * A message on the chat's own session: one a subagent session of the chat sent back is its report
 * (an agent may send it only in this copy). Its task is read from the subagent's own copy.
 */
export const onChatMessage: Fold = (tx, ctx, update) => {
  const from = str(update, 'senderSessionId')
  const to = str(update, 'recipientSessionId')
  const live = tx.state.live[ctx.session]
  if (from === null || !live?.marks[from]?.session) return
  if (to !== null && childrenOf(live, from).has(to)) return
  const text = list(update, 'content').flatMap((block) => str(block, 'text') ?? [])
  if (text.length === 0) return
  changeMark(tx, { ...ctx, subagent: from }, (mark) => ({ ...mark, report: text.join('\n') }))
}

const NOT_SHOWN: Fold = (tx, _ctx, update) =>
  log(tx, 'debug', `a subagent's ${str(update, 'sessionUpdate') ?? '?'} is not shown`)

/** What a child's own update does: its items and state are the subagent's; its chat's are not. */
const CHILD_FOLDS: Folds<UpdateKind> = {
  ...FOLD_TEXT,
  ...FOLD_TOOLS,
  ...FOLD_TERMINALS,
  state_update: onChildState,
  subagent_update: onSubagentUpdate,
  session_message: onChildMessage,
  session_message_chunk: NOT_SHOWN,
  replay_complete: NOT_SHOWN,
  cursor_update: NOT_SHOWN,
  plan_update: NOT_SHOWN,
  plan_removed: NOT_SHOWN,
  available_commands_update: NOT_SHOWN,
  config_option_update: NOT_SHOWN,
  session_info_update: NOT_SHOWN,
  usage_update: NOT_SHOWN,
  notice: NOT_SHOWN,
  prompt_suggestions_update: NOT_SHOWN,
}

/** One update of a child session, folded into its chat (`ctx.session`) as `ctx.subagent`'s. */
export function onChildUpdate(tx: Tx, ctx: Ctx, update: Obj): void {
  const kind = knownTag(update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  if (kind) CHILD_FOLDS[kind](tx, ctx, update)
  else log(tx, 'debug', `a subagent's update of an unknown kind was skipped`)
}

/** Stop a subagent session alone, while it runs and its agent lets it be stopped so. */
export function onSubagentStop(tx: Tx, chat: SessionId, id: string): void {
  const session = tx.state.live[chat]?.marks[id]?.session
  const target = sessionId(id)
  if (!session?.cancel || ENDS[session.phase] || !target) return
  tell(tx, 'session/cancel', { sessionId: target })
}
