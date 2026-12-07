/**
 * Questions the daemon puts to the person: a permission (`session/request_permission`), a form
 * or a link (`elicitation/create`). Each waits in its session (the turn reads `waiting`) until
 * the person answers, the daemon withdraws it (`$/cancel_request`: someone else answered first)
 * or a link's flow completes (`elicitation/complete`). When no page shows its session, the person
 * is told outside the chat. A form or a link tied to an agent's sign-in rather than a session (its
 * `requestId` is this client's `auth/login`, as ACP scopes a question asked before any session)
 * waits with that agent (`AgentsView.asking`) until answered, completed or the login ends.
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
  HarnessId,
  SessionId,
  TurnState,
} from '@localix-code/contracts'
import { askId, CHOICES } from '@localix-code/contracts'

import { fieldsOf } from './ask-form.ts'
import { signingIn } from './agent-busy.ts'
import { chatOf } from './child-sessions.ts'
import type { AskRef } from './state.ts'
import { without } from './state.ts'
import { UNDER_WAY } from './fold-turn.ts'
import { mergeTool } from './tools.ts'
import type { Tx } from './tx.ts'
import { effect, emit, log, meta, own, refuse, reply } from './tx.ts'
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

/** The agent's sign-in question, shown with it, or none. */
function setAsking(tx: Tx, asking: { readonly id: HarnessId; readonly ask: Ask } | null): void {
  emit(tx, { op: 'agents', agents: { ...tx.state.view.agents, asking } })
}

/** `id`'s sign-in waits on no page any more. */
function stopWaiting(tx: Tx, id: HarnessId): void {
  if (tx.state.view.agents.waiting?.id !== id) return
  emit(tx, { op: 'agents', agents: { ...tx.state.view.agents, waiting: null } })
}

/** Which answers to a sign-in's page mean the person went to it. */
const OPENS: { readonly [K in Answer['kind']]: boolean } = {
  option: false,
  form: false,
  accept: true,
  decline: false,
  cancel: false,
}

function add(tx: Tx, ref: AskRef, ask: Ask, text: string): void {
  if (ref.session === null) {
    if (ref.signIn === null) return
    tx.state = { ...tx.state, asks: { ...tx.state.asks, [ask.id]: ref } }
    return setAsking(tx, { id: ref.signIn, ask })
  }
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
  if (ref.session === null) {
    if (tx.state.view.agents.asking?.ask.id === id) setAsking(tx, null)
    return ref
  }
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
  const ref: AskRef = { session, signIn: null, ask: rpc, kind: 'permission', elicitation: null }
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

/**
 * The agent whose sign-in a question tied to a request belongs to. localixd sends such a question
 * only to the client whose call it is, numbered by that call's id on the wire, which the core does
 * not see (the SDK numbers it). The core runs one sign-in at a time (`agent-busy.ts`), so a
 * question tied to a request while a sign-in runs is that sign-in's; while none runs, it is no one's.
 */
function signInOf(tx: Tx, body: ReturnType<typeof obj>): HarnessId | null {
  if (typeof body?.['requestId'] !== 'number') return null
  return signingIn(tx.state.view.agents.busy)
}

export function onElicitation(tx: Tx, rpc: RpcId, params: unknown): void {
  const body = obj(params)
  const asked = sessionOf(body)
  const session = asked && tx.state.view.open[asked] ? asked : null
  const signIn = asked ? null : signInOf(tx, body)
  const mode = knownTag(body, isKnownCreateElicitationRequest, (known) => known.mode)
  const ask = body && mode ? MODES[mode](tx, idOf(rpc), body) : null
  if ((!session && !signIn) || !ask) {
    log(tx, 'warn', `a ${str(body, 'mode') ?? ''} question this client cannot show was declined`)
    return reply(tx, rpc, { action: 'decline' } satisfies CreateElicitationResponse)
  }
  const elicitation = str(body, 'elicitationId')
  const ref: AskRef = { session, signIn, ask: rpc, kind: ask.kind, elicitation }
  add(tx, ref, ask, `The agent asks: ${str(body, 'message') ?? 'a question'}`)
}

/**
 * `id`'s sign-in is stopped by the person: each question it asked is answered as cancelled (an
 * agent that still waits on its link or form stops at that alone) and goes.
 */
export function cancelSignInAsks(tx: Tx, id: HarnessId): void {
  for (const [ask, ref] of Object.entries(tx.state.asks)) {
    if (ref.signIn !== id) continue
    remove(tx, own(askId, ask))
    reply(tx, ref.ask, RESPONSES[ref.kind].cancel({ kind: 'cancel' }))
  }
  stopWaiting(tx, id)
}

/** `id`'s login ended: what it asked waits for nothing now, so it goes, unanswered. */
export function dropSignInAsks(tx: Tx, id: HarnessId): void {
  for (const [ask, ref] of Object.entries(tx.state.asks)) {
    if (ref.signIn === id) remove(tx, own(askId, ask))
  }
  stopWaiting(tx, id)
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
  const signing = tx.state.view.agents.asking
  const ref = remove(tx, intent.ask)
  if (!ref) return log(tx, 'info', `the question ${intent.ask} is no longer open`)
  const respond = RESPONSES[ref.kind][intent.answer.kind] as (answer: Answer) => unknown
  reply(tx, ref.ask, respond(intent.answer))
  // A sign-in's page the person went to: its agent now waits for the browser to come back.
  if (signing?.ask.id !== intent.ask || !('url' in signing.ask) || !OPENS[intent.answer.kind])
    return
  const waiting = { id: signing.id, url: signing.ask.url }
  emit(tx, { op: 'agents', agents: { ...tx.state.view.agents, waiting } })
}

/** A request this client does not serve (`_ai.localix/access/ask`, anything new). */
export function onUnknownRequest(tx: Tx, rpc: RpcId, method: string): void {
  log(tx, 'info', `the daemon asked '${method}', which this client does not offer`)
  refuse(tx, rpc, { code: -32601, message: 'Method not found', data: { method } })
}
