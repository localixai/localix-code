/**
 * The agents panel, read from the wire: the ACP registry's list (`_ai.localix/harnesses/available`),
 * adding and removing one (`harnesses/add`, `remove`), the daemon's steps as it makes them ready
 * (`harnesses/preparing`), and a harness's sign-in passed through the daemon (ACP's `auth/login`,
 * `auth/logout`, `auth/status`, `auth/status_update`, each naming the harness in
 * `_meta["ai.localix/harness"]`). Which changes may run at once `agent-busy.ts` says. Harnesses
 * are opaque data: nothing branches on one (S21).
 */
import type {
  AgentAction,
  AgentsView,
  CommandWords,
  HarnessId,
  PrepState,
  PrepStep,
  RegistryAgentView,
} from '@localix-code/contracts'
import { harnessId, PREP_STATES } from '@localix-code/contracts'

import { blocked, SIGNS_IN, withBusy, withoutBusy } from './agent-busy.ts'
import { askAccounts, askHarnesses, forgetEnded, signInAnswered } from './agent-word.ts'
import { cancelSignInAsks, dropSignInAsks } from './asks.ts'
import { harnessViews } from './daemon.ts'
import { cancelSignInTerminal, openSignInTerminal } from './sign-in-terminal.ts'
import type { CallError } from './link.ts'
import { harnessesChanged } from './draft.ts'
import { about, requestStatus } from './sign-in.ts'
import type { Tag } from './state.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, log, settle, waitingCall } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, list, num, obj, str, strings } from './wire.ts'

/** The tag of a change on an agent. */
type AgentTag = Extract<Tag, { kind: 'agent' }>

/** The device's decision the panel's changes need; a device without it sees why, not a button. */
const MANAGE = 'daemon.update'
/** What naming a program for the machine to run needs beside it: an agent added by its command. */
const PROGRAM = 'mcp.local'
const STATES: readonly string[] = PREP_STATES
/** Which steps stay in sight once every step has ended: a failure alone. */
const KEPT: { readonly [S in PrepState]: boolean } = {
  waiting: false,
  running: false,
  done: false,
  failed: true,
}

function agents(tx: Tx): AgentsView {
  return tx.state.view.agents
}

function put(tx: Tx, change: Partial<AgentsView>): void {
  emit(tx, { op: 'agents', agents: { ...agents(tx), ...change } })
}

function denied(tx: Tx, decision: string): boolean {
  return tx.state.view.connection.denied.includes(decision)
}

function agentOf(entry: Obj): RegistryAgentView[] {
  const id = harnessId(str(entry, 'id') ?? '')
  if (!id) return []
  return [
    {
      id,
      name: str(entry, 'name') ?? id,
      version: str(entry, 'version') ?? '',
      description: str(entry, 'description'),
      icon: str(entry, 'icon'),
      install: str(entry, 'install'),
      unavailable: str(entry, 'unavailable'),
      added: bool(entry, 'added') ?? false,
    },
  ]
}

function stepOf(entry: Obj): PrepStep[] {
  const state = str(entry, 'state') ?? ''
  if (!STATES.includes(state)) return []
  const harness = str(entry, 'harness')
  return [
    {
      kind: str(entry, 'kind') ?? '',
      harness: harness ? harnessId(harness) : null,
      name: str(entry, 'name'),
      version: str(entry, 'version'),
      state: state as PrepState,
      error: str(entry, 'error'),
      received: num(entry, 'received'),
      size: num(entry, 'size'),
    },
  ]
}

/** Opens the panel: the registry's list, and each harness asked for its sign-in. */
export function onCatalog(tx: Tx): void {
  askHarnesses(tx)
  askAccounts(tx)
  if (denied(tx, MANAGE)) {
    return put(tx, { catalog: 'failed', catalogError: 'This device may not add agents.' })
  }
  // A list read before stays while it is read again: a place opened twice never blinks empty.
  if (agents(tx).available.length === 0) put(tx, { catalog: 'loading', catalogError: null })
  call(tx, '_ai.localix/harnesses/available', {}, { kind: 'catalog' })
}

export function onCatalogResult(tx: Tx, result: unknown): void {
  const available = list(obj(result), 'agents').flatMap(agentOf)
  put(tx, { catalog: 'ready', available, catalogError: null })
}

/** A daemon older than these methods answers that it has none (JSON-RPC's method not found). */
const NOT_OFFERED = -32601
/** JSON-RPC's "request cancelled": the answer to a sign-in the person stopped. */
const CANCELLED = -32800

/** Whether a waiting request is `id`'s sign-in: an agent change that signs in or out. */
function isSignInOf(tag: Tag, id: HarnessId): boolean {
  return 'id' in tag && 'action' in tag && tag.id === id && Object.hasOwn(SIGNS_IN, tag.action)
    ? SIGNS_IN[tag.action as AgentAction]
    : false
}
const TOO_OLD = 'Update localixd to 0.3.0 or later to add agents here.'

/** What a failure says where the daemon gave only the protocol's bare word for it. */
const UNREAD = 'The ACP registry could not be read.'
/** Said after it where this device may add one so. */
const BY_COMMAND = ' An agent can still be added by its command.'
/** JSON-RPC's own words for its errors, which tell a person nothing. */
const BARE = new Set(['', 'internal error', 'server error', 'invalid params'])

export function onCatalogFailed(tx: Tx, error: CallError): void {
  const bare = BARE.has(error.message.trim().toLowerCase())
  const unread = denied(tx, PROGRAM) ? UNREAD : UNREAD + BY_COMMAND
  const said = error.code === NOT_OFFERED ? TOO_OLD : bare ? unread : error.message
  if (agents(tx).available.length > 0)
    return log(tx, 'warn', `the registry was not read again: ${said}`)
  put(tx, { catalog: 'failed', catalogError: said })
}

/**
 * Starts one change on `id`, as `agent-busy.ts` allows: not while it waits on another, and a
 * sign-in in place of another agent's, which is cancelled first. A failure said of `id` before
 * goes; another agent's stays.
 */
function begin(tx: Tx, id: HarnessId, action: AgentAction): boolean {
  const { waits, replaces } = blocked(agents(tx).busy, id, action)
  if (waits !== null) {
    log(tx, 'debug', `${action} ${id} waits: ${waits}`)
    return false
  }
  if (replaces !== null) onSignInCancel(tx, replaces)
  forgetEnded(tx, id)
  const failed = agents(tx).failed?.id === id ? null : agents(tx).failed
  put(tx, { busy: withBusy(agents(tx).busy, id, action), notes: [], failed })
  return true
}

/**
 * The person stops `id`'s sign-in: its `auth/login` is given up (the SDK cancels it at the daemon,
 * which cancels it at the agent, and drops a late answer), what it asked is answered as cancelled,
 * and the agent is free again. Stopping is no failure: nothing is said.
 */
export function onSignInCancel(tx: Tx, id: HarnessId): void {
  forgetEnded(tx, id)
  if (cancelSignInTerminal(tx, id)) return
  if (!SIGNS_IN[agents(tx).busy[id] ?? 'add']) return
  const login = waitingCall(tx, (tag) => isSignInOf(tag, id))
  if (login !== null) {
    settle(tx, login)
    effect(tx, { kind: 'abandon', call: login })
  }
  cancelSignInAsks(tx, id)
  put(tx, { busy: withoutBusy(agents(tx).busy, id) })
}

export function onAgentAdd(tx: Tx, id: HarnessId, force: boolean): void {
  if (!begin(tx, id, 'add')) return
  call(tx, '_ai.localix/harnesses/add', { id, force }, { kind: 'agent', id, action: 'add' })
}

/** Adds an agent by the command that starts it; the daemon writes it into `harnesses.toml`. */
export function onAgentDefine(tx: Tx, id: HarnessId, name: string, argv: CommandWords): void {
  if (!begin(tx, id, 'add')) return
  const words: [string, ...string[]] = [...argv]
  const command = { name, argv: words }
  call(
    tx,
    '_ai.localix/harnesses/add',
    { id, force: false, command },
    { kind: 'agent', id, action: 'add' },
  )
}

export function onAgentRemove(tx: Tx, id: HarnessId): void {
  if (!begin(tx, id, 'remove')) return
  call(tx, '_ai.localix/harnesses/remove', { id }, { kind: 'agent', id, action: 'remove' })
}

export function onSignIn(tx: Tx, id: HarnessId, method: string): void {
  if (openSignInTerminal(tx, id, method) || !begin(tx, id, 'signin')) return
  call(
    tx,
    'auth/login',
    { methodId: method, ...about(id) },
    { kind: 'agent', id, action: 'signin', method },
  )
}

/** Signs `id` out; with `signInBy`, a switch of account: its answer begins the sign-in by that way. */
export function onSignOut(tx: Tx, id: HarnessId, signInBy?: string): void {
  if (!begin(tx, id, 'signout')) return
  const tag = { kind: 'agent', id, action: 'signout' } as const
  call(tx, 'auth/logout', about(id), signInBy === undefined ? tag : { ...tag, signInBy })
}

/** A change answered: the new harness list where it has one, the catalog's mark kept true. */
export function onAgentResult(tx: Tx, tag: AgentTag, result: unknown): void {
  const { id, action, method } = tag
  const answer = obj(result)
  if (action === 'add' || action === 'remove') {
    const harnesses = harnessViews(list(answer, 'harnesses'))
    harnessesChanged(tx, harnesses)
  }
  const available = agents(tx).available.map((agent) =>
    agent.id === id && (action === 'add' || action === 'remove')
      ? { ...agent, added: action === 'add' }
      : agent,
  )
  put(tx, {
    busy: withoutBusy(agents(tx).busy, id),
    notes: strings(answer, 'notes'),
    available,
  })
  if (action === 'signin') dropSignInAsks(tx, id)
  if (action === 'signin' && method !== undefined) signInAnswered(tx, id, method)
  if (action === 'signin' || action === 'signout') requestStatus(tx, id)
}

export function onAgentFailed(tx: Tx, id: HarnessId, action: AgentAction, error: CallError): void {
  log(tx, 'warn', `${action} ${id} failed: ${error.message}`)
  if (action === 'signin') dropSignInAsks(tx, id)
  const busy = withoutBusy(agents(tx).busy, id)
  // A sign-in the person stopped is answered as cancelled: nothing failed.
  if (error.code === CANCELLED) return put(tx, { busy })
  put(tx, { busy, failed: { id, action, message: error.message } })
}

export function onPreparing(tx: Tx, params: unknown): void {
  const said = obj(params)
  const steps = list(said, 'steps').flatMap(stepOf)
  // Once every step ended, only a failure is worth keeping in sight.
  const preparing = bool(said, 'done') ? steps.filter((step) => KEPT[step.state]) : steps
  put(tx, { preparing })
}
