/**
 * Questions the daemon puts to the person: a permission (`session/request_permission`), a form
 * or a link (`elicitation/create`). Each waits in its session (the turn reads `waiting`) until
 * the person answers, the daemon withdraws it (`$/cancel_request`: someone else answered first)
 * or a link's flow completes (`elicitation/complete`). When no page shows its session, the person
 * is told outside the chat.
 */
import type {
  CreateElicitationResponse,
  KnownCreateElicitationRequest,
  RequestPermissionResponse,
  RpcId,
} from '@localix-ai/localixd-sdk'
import { isKnownCreateElicitationRequest } from '@localix-ai/localixd-sdk'
import type {
  Answer,
  Ask,
  AskId,
  AskKind,
  Choice,
  CoreIntent,
  SessionId,
  TurnState,
} from '@localix-code/contracts'
import { askId, CHOICES } from '@localix-code/contracts'

import { fieldsOf } from './ask-form.ts'
import { chatOf } from './child-sessions.ts'
import type { AskRef } from './state.ts'
import { without } from './state.ts'
import { UNDER_WAY } from './fold-turn.ts'
import { mergeTool } from './tools.ts'
import type { Tx } from './tx.ts'
import { effect, log, meta, own, refuse, reply } from './tx.ts'
import { child, knownTag, list, obj, sessionOf, str, within } from './wire.ts'

function shown(tx: Tx, session: SessionId): boolean {
  return tx.state.views.some((view) => {
    const route = tx.state.routes[view]
    return route !== undefined && 'session' in route && route.session === session
  })
}

/** The turn's state once its last question is gone: it goes on running. */
const ANSWERED: { readonly [K in TurnState]: TurnState } = {
  idle: 'idle',
  running: 'running',
  waiting: 'running',
}

function setAsks(tx: Tx, session: SessionId, asks: readonly Ask[]): void {
  const turn = tx.state.view.open[session]?.turn
  if (!turn) return
  const state: TurnState = asks.length > 0 ? 'waiting' : ANSWERED[turn.state]
  // A question to an idle chat starts a turn now: the last turn's end is not its start.
  const starts = !UNDER_WAY[turn.state] && UNDER_WAY[state]
  const next = starts ? { state, since: tx.now, stopReason: null } : { ...turn, state }
  meta(tx, session, { asks, turn: next })
}

function add(tx: Tx, ref: AskRef, ask: Ask, text: string): void {
  const view = tx.state.view.open[ref.session]
  if (!view) return
  tx.state = { ...tx.state, asks: { ...tx.state.asks, [ask.id]: ref } }
  setAsks(tx, ref.session, [...view.asks.filter((each) => each.id !== ask.id), ask])
  if (!shown(tx, ref.session)) {
    effect(tx, { kind: 'notify', level: 'info', text, session: ref.session })
  }
}

function remove(tx: Tx, id: AskId): AskRef | null {
  const ref = tx.state.asks[id]
  if (!ref) return null
  tx.state = { ...tx.state, asks: without(tx.state.asks, id) }
  const view = tx.state.view.open[ref.session]
  if (view)
    setAsks(
      tx,
      ref.session,
      view.asks.filter((ask) => ask.id !== id),
    )
  return ref
}

const idOf = (rpc: RpcId): AskId => own(askId, `${rpc}`)

const CANCELLED: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } }

export function onPermission(tx: Tx, rpc: RpcId, params: unknown): void {
  const body = obj(params)
  const asked = sessionOf(body)
  // A subagent session's question is its chat's, about a call of that subagent's.
  const open = asked && tx.state.view.open[asked] ? asked : null
  const session = open ?? (asked ? chatOf(tx.state, asked) : null)
  if (!asked || !session) {
    log(tx, 'warn', `a permission for a session not open here (${asked ?? '?'})`)
    return reply(tx, rpc, CANCELLED)
  }
  const subagent = open ? null : asked
  const call = child(child(body, 'subject'), 'toolCall')
  const tool = call ? mergeTool(tx, { session, at: tx.now, subagent }, call) : null
  const title = str(body, 'title') ?? 'Permission'
  const options = list(body, 'options').flatMap((option) => {
    const id = str(option, 'optionId')
    if (id === null) return []
    const choice: Choice = within(CHOICES, str(option, 'kind'), 'reject_once')
    return [{ id, name: str(option, 'name') ?? id, choice }]
  })
  const id = idOf(rpc)
  const ref: AskRef = { session, ask: rpc, kind: 'permission', elicitation: null }
  add(tx, ref, { kind: 'permission', id, title, tool, options }, `The agent asks: ${title}`)
}

type Make = (tx: Tx, id: AskId, body: NonNullable<ReturnType<typeof obj>>) => Ask | null

const MODES: { readonly [K in KnownCreateElicitationRequest['mode']]: Make } = {
  form: (tx, id, body) => {
    const { fields, skipped } = fieldsOf(child(body, 'requestedSchema'))
    if (skipped.length > 0) log(tx, 'warn', `form fields not shown: ${skipped.join(', ')}`)
    return { kind: 'form', id, message: str(body, 'message') ?? '', fields }
  },
  url: (_tx, id, body) => {
    const url = str(body, 'url')
    return url === null ? null : { kind: 'link', id, message: str(body, 'message') ?? '', url }
  },
}

export function onElicitation(tx: Tx, rpc: RpcId, params: unknown): void {
  const body = obj(params)
  const session = sessionOf(body)
  const mode = knownTag(body, isKnownCreateElicitationRequest, (known) => known.mode)
  const ask = body && mode ? MODES[mode](tx, idOf(rpc), body) : null
  if (!session || !tx.state.view.open[session] || !ask) {
    log(tx, 'warn', `a ${str(body, 'mode') ?? ''} question this client cannot show was declined`)
    return reply(tx, rpc, { action: 'decline' } satisfies CreateElicitationResponse)
  }
  const elicitation = str(body, 'elicitationId')
  const ref: AskRef = { session, ask: rpc, kind: ask.kind, elicitation }
  add(tx, ref, ask, `The agent asks: ${str(body, 'message') ?? 'a question'}`)
}

export function onElicitationComplete(tx: Tx, params: unknown): void {
  const elicitation = str(obj(params), 'elicitationId')
  const found = Object.entries(tx.state.asks).find(([, ref]) => ref.elicitation === elicitation)
  if (found) remove(tx, own(askId, found[0]))
}

type Responses = {
  readonly [K in Answer['kind']]: (answer: Extract<Answer, { kind: K }>) => unknown
}

const ELICITATION: Responses = {
  option: () => ({ action: 'cancel' }),
  form: (answer) => ({ action: 'accept', content: answer.values }),
  accept: () => ({ action: 'accept' }),
  decline: () => ({ action: 'decline' }),
  cancel: () => ({ action: 'cancel' }),
}

const RESPONSES: { readonly [K in AskKind]: Responses } = {
  permission: {
    option: (answer) => ({ outcome: { outcome: 'selected', optionId: answer.option } }),
    form: () => CANCELLED,
    accept: () => CANCELLED,
    decline: () => CANCELLED,
    cancel: () => CANCELLED,
  },
  form: ELICITATION,
  link: { ...ELICITATION, form: () => ({ action: 'accept' }) },
}

/**
 * `$/cancel_request`: the question was answered elsewhere or its work ended. ACP has the client
 * answer a withdrawn question as cancelled, so it is, and it leaves the session.
 */
export function onWithdrawnAsk(tx: Tx, rpc: RpcId): void {
  const ref = remove(tx, idOf(rpc))
  if (ref) reply(tx, ref.ask, RESPONSES[ref.kind].cancel({ kind: 'cancel' }))
}

export function onAnswer(tx: Tx, intent: Extract<CoreIntent, { type: 'answer' }>): void {
  const ref = remove(tx, intent.ask)
  if (!ref) return log(tx, 'info', `the question ${intent.ask} is no longer open`)
  const respond = RESPONSES[ref.kind][intent.answer.kind] as (answer: Answer) => unknown
  reply(tx, ref.ask, respond(intent.answer))
}

/** A request this client does not serve (`_ai.localix/access/ask`, anything new). */
export function onUnknownRequest(tx: Tx, rpc: RpcId, method: string): void {
  log(tx, 'info', `the daemon asked '${method}', which this client does not offer`)
  refuse(tx, rpc, { code: -32601, message: 'Method not found', data: { method } })
}
