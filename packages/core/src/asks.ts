/**
 * Questions the daemon puts to the person: a permission (`session/request_permission`), a form or a
 * link (`elicitation/create`). Each waits in its session (the turn reads `waiting`) until the
 * person answers, the daemon withdraws it (`$/cancel_request`: someone else answered first) or a
 * link's flow completes (`elicitation/complete`); the turn's end takes none away (`turn.ts`). When
 * no page shows its session, the person is told outside the chat. One of a session no view here has
 * open (a chat read for a prompt or let go to make room, which the daemon still sends this client)
 * is never answered for the person: the first answer is the agent's, and another device may show
 * it. It waits unshown until its chat is opened here or it is withdrawn. A form or a link tied to
 * an agent's sign-in rather than a session (its `requestId` is this client's `auth/login`, as ACP
 * scopes a question asked before any session) waits with that agent (`AgentsView.asking`) until
 * answered, completed or the login ends.
 */
import type {
  CreateElicitationResponse,
  KnownCreateElicitationRequest,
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
  OpenState,
  SessionId,
} from '@localix-code/contracts'
import { askId, CHOICES, sessionId } from '@localix-code/contracts'

import { CANCELLED, RESPONSES } from './ask-answers.ts'
import { fieldsOf } from './ask-form.ts'
import { signingIn } from './agent-busy.ts'
import { chatOf } from './child-sessions.ts'
import { answeredBefore, holdAnswer, rememberAnswer } from './kept-asks.ts'
import type { AskRef, UnshownAsk } from './state.ts'
import { without } from './state.ts'
import { mergeTool } from './tools.ts'
import { ANSWERED, setTurn, turnOf, UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { effect, emit, findTool, log, meta, own, reply, said } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, list, metaOf, obj, sessionOf, str, within } from './wire.ts'

function shown(tx: Tx, session: SessionId): boolean {
  return tx.state.views.some((view) => {
    const route = tx.state.routes[view]
    return route !== undefined && 'session' in route && route.session === session
  })
}

/** The questions open in the chat now; `begins` when one that came says its turn runs. */
function setAsks(tx: Tx, session: SessionId, asks: readonly Ask[], begins: boolean): void {
  const turn = turnOf(tx, session)
  if (!turn) return
  meta(tx, session, { asks })
  // The agent asks in a turn: to an idle chat, one that starts now, not when the last one ended.
  if (begins && !UNDER_WAY[turn.state])
    return setTurn(tx, session, { state: 'waiting', since: tx.now, stopReason: null })
  setTurn(tx, session, asks.length > 0 ? turn : { ...turn, state: ANSWERED[turn.state] })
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
  if (!tx.state.view.open[ref.session] || answeredBefore(tx, ref, ask)) return
  const view = tx.state.view.open[ref.session]
  if (!view) return
  tx.state = { ...tx.state, asks: { ...tx.state.asks, [ask.id]: ref } }
  // A subagent may ask when the chat's turn is over: that starts none.
  const asks = [...view.asks.filter((each) => each.id !== ask.id), ask]
  setAsks(tx, ref.session, asks, ref.subagent === null)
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
      false,
    )
  return ref
}

/** The open chat a question of session `asked` is shown in: its own, or, for a subagent that has
 *  a session of its own, the chat it works in: the one the question names (`ai.localix/chat`),
 *  else, from a daemon that does not name it, the one that announced the subagent here; null when
 *  none is open here. */
function chatAsked(tx: Tx, asked: SessionId, named: string | null): SessionId | null {
  if (tx.state.view.open[asked]) return asked
  const chat = named === null ? null : sessionId(named)
  return chat && tx.state.view.open[chat] ? chat : chatOf(tx.state, asked)
}

const idOf = (rpc: RpcId): AskId => own(askId, `${rpc}`)

type SessionAsk = UnshownAsk['request']['method']
type PermissionParams = Extract<
  UnshownAsk['request'],
  { method: 'session/request_permission' }
>['params']
type ElicitationParams = Extract<UnshownAsk['request'], { method: 'elicitation/create' }>['params']

/** The chat a subagent's question names (`ai.localix/chat`), by the method it came by. */
const CHAT_OF: { readonly [M in SessionAsk]: (body: Obj | null) => string | null } = {
  'session/request_permission': (body) =>
    metaOf('RequestPermissionRequest', body, 'ai.localix/chat'),
  'elicitation/create': (body) => metaOf('CreateElicitationRequest', body, 'ai.localix/chat'),
}

/** What a question is answered as when it is withdrawn unshown: a link's cancel is a form's. */
const KIND_OF: { readonly [M in SessionAsk]: AskKind } = {
  'session/request_permission': 'permission',
  'elicitation/create': 'form',
}

/** The session a question is of, or for a subagent's the chat it names, as the list has it. */
function listedOf(tx: Tx, body: ReturnType<typeof obj>, named: string | null): SessionId | null {
  const ids = [named, sessionOf(body)]
  return tx.state.view.sessions.find((row) => ids.includes(row.id))?.id ?? null
}

/** A question of a session not open here is kept as it came, and the person told of its chat. */
function leaveUnshown(tx: Tx, ask: RpcId, request: UnshownAsk['request']): void {
  const id = idOf(ask)
  tx.state = { ...tx.state, unshown: { ...tx.state.unshown, [id]: { ask, request } } }
  const body = obj(request.params)
  const listed = listedOf(tx, body, CHAT_OF[request.method](body))
  log(tx, 'info', `a question for a session not open here waits (${sessionOf(body) ?? '?'})`)
  if (!listed) return
  const text = `The agent asks: ${str(body, 'title') ?? str(body, 'message') ?? 'a question'}`
  effect(tx, { kind: 'notify', level: 'info', text, session: listed })
}

/** Whether a chat's history was read, so what its questions are about is there. */
const HISTORY_READ: { readonly [S in OpenState]: boolean } = { opening: false, live: true }

/** Every question left unshown whose chat is open here now, its history read, is shown in it. */
export function showUnshown(tx: Tx): void {
  for (const [id, { ask, request }] of Object.entries(tx.state.unshown)) {
    const body = obj(request.params)
    const asked = sessionOf(body)
    const chat = asked && chatAsked(tx, asked, CHAT_OF[request.method](body))
    if (!chat || !HISTORY_READ[tx.state.view.open[chat]?.open ?? 'opening']) continue
    tx.state = { ...tx.state, unshown: without(tx.state.unshown, own(askId, id)) }
    const show = ASKED[request.method] as (tx: Tx, ask: RpcId, params: unknown) => void
    show(tx, ask, request.params)
  }
}

export function onPermission(tx: Tx, rpc: RpcId, params: PermissionParams): void {
  const body = obj(params)
  const asked = sessionOf(body)
  const named = CHAT_OF['session/request_permission'](body)
  if (!asked) {
    log(tx, 'warn', 'a permission that names no session was cancelled')
    return reply(tx, rpc, CANCELLED)
  }
  const session = chatAsked(tx, asked, named)
  if (!session) return leaveUnshown(tx, rpc, { method: 'session/request_permission', params })
  // A subagent session's question is its chat's, about a call of that subagent's.
  const subagent = session === asked ? null : asked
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
  const by = subagent ?? (tool ? (findTool(tx, session, tool)?.subagent ?? null) : null)
  const asker = { session, subagent: by, signIn: null }
  const ref: AskRef = { ...asker, ask: rpc, kind: 'permission', elicitation: null }
  add(tx, ref, { kind: 'permission', id, title, tool, options }, `The agent asks: ${title}`)
}

type Make = (tx: Tx, id: AskId, body: NonNullable<ReturnType<typeof obj>>) => Ask | null

function webUrlOf(raw: string | null): string | null {
  if (raw === null) return null
  try {
    const { protocol } = new URL(raw)
    return protocol === 'http:' || protocol === 'https:' ? raw : null
  } catch {
    return null
  }
}

const MODES: { readonly [K in KnownCreateElicitationRequest['mode']]: Make } = {
  form: (tx, id, body) => {
    const { fields, skipped } = fieldsOf(child(body, 'requestedSchema'))
    if (skipped.length > 0) log(tx, 'warn', `form fields not shown: ${skipped.join(', ')}`)
    return { kind: 'form', id, message: str(body, 'message') ?? '', fields }
  },
  url: (_tx, id, body) => {
    const url = webUrlOf(str(body, 'url'))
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

export function onElicitation(tx: Tx, rpc: RpcId, params: ElicitationParams): void {
  const body = obj(params)
  const asked = sessionOf(body)
  const named = CHAT_OF['elicitation/create'](body)
  const session = asked && chatAsked(tx, asked, named)
  const signIn = asked ? null : signInOf(tx, body)
  const mode = knownTag(body, isKnownCreateElicitationRequest, (known) => known.mode)
  const ask = body && mode ? MODES[mode](tx, idOf(rpc), body) : null
  if (asked && !session && ask)
    return leaveUnshown(tx, rpc, { method: 'elicitation/create', params })
  if ((!session && !signIn) || !ask) {
    log(tx, 'warn', `a ${str(body, 'mode') ?? ''} question this client cannot show was declined`)
    return reply(tx, rpc, { action: 'decline' } satisfies CreateElicitationResponse)
  }
  const elicitation = str(body, 'elicitationId')
  const subagent = session === asked ? null : asked
  const ref: AskRef = { session, subagent, signIn, ask: rpc, kind: ask.kind, elicitation }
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

/** A session's question by its method, as it comes or as its chat is opened here. */
const ASKED: {
  readonly [M in SessionAsk]: (
    tx: Tx,
    rpc: RpcId,
    params: Extract<UnshownAsk['request'], { method: M }>['params'],
  ) => void
} = {
  'session/request_permission': onPermission,
  'elicitation/create': onElicitation,
}

export function onElicitationComplete(tx: Tx, params: unknown): void {
  const elicitation = str(obj(params), 'elicitationId')
  for (const { ask, request } of Object.values(tx.state.unshown)) {
    if (str(obj(request.params), 'elicitationId') !== elicitation) continue
    tx.state = { ...tx.state, unshown: without(tx.state.unshown, idOf(ask)) }
  }
  const found = Object.entries(tx.state.asks).find(([, ref]) => ref.elicitation === elicitation)
  if (found) remove(tx, own(askId, found[0]))
}

/**
 * `$/cancel_request`: the question was answered elsewhere or its work ended. ACP has the client
 * answer a withdrawn question as cancelled, so it is, and it leaves the session.
 */
export function onWithdrawnAsk(tx: Tx, rpc: RpcId): void {
  const id = idOf(rpc)
  const unshown = tx.state.unshown[id]
  if (unshown) {
    tx.state = { ...tx.state, unshown: without(tx.state.unshown, id) }
    return reply(tx, rpc, RESPONSES[KIND_OF[unshown.request.method]].cancel({ kind: 'cancel' }))
  }
  const ref = remove(tx, id)
  if (ref) reply(tx, ref.ask, RESPONSES[ref.kind].cancel({ kind: 'cancel' }))
}

export function onAnswer(tx: Tx, intent: Extract<CoreIntent, { type: 'answer' }>): void {
  const signing = tx.state.view.agents.asking
  rememberAnswer(tx, intent.ask, intent.answer)
  const ref = remove(tx, intent.ask)
  if (!ref && holdAnswer(tx, intent.ask, intent.answer)) return
  if (!ref) return log(tx, 'info', `the question ${intent.ask} is no longer open`)
  const respond = RESPONSES[ref.kind][intent.answer.kind] as (answer: Answer) => unknown
  reply(tx, ref.ask, respond(intent.answer))
  said(tx)
  // A sign-in's page the person went to: its agent now waits for the browser to come back.
  if (signing?.ask.id !== intent.ask || !('url' in signing.ask) || !OPENS[intent.answer.kind])
    return
  const waiting = { id: signing.id, url: signing.ask.url, message: signing.ask.message ?? '' }
  emit(tx, { op: 'agents', agents: { ...tx.state.view.agents, waiting } })
}
