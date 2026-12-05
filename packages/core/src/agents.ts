/**
 * The agents panel, read from the wire: the ACP registry's list (`_ai.localix/harnesses/available`),
 * adding and removing one (`harnesses/add`, `remove`), the daemon's steps as it makes them ready
 * (`harnesses/preparing`), and a harness's sign-in passed through the daemon (ACP's `auth/login`,
 * `auth/logout`, `auth/status`, `auth/status_update`, each naming the harness in
 * `_meta["ai.localix/harness"]`). One change at a time, as the daemon runs them. Harnesses are
 * opaque data: nothing branches on one (S21).
 */
import type {
  AccountView,
  AgentAction,
  AgentsView,
  CommandWords,
  HarnessId,
  PrepState,
  PrepStep,
  RegistryAgentView,
  SignInState,
} from '@localix-code/contracts'
import { harnessId, PREP_STATES } from '@localix-code/contracts'

import { dropSignInAsks } from './asks.ts'
import { harnessViews } from './daemon.ts'
import type { CallError } from './link.ts'
import { harnessesChanged } from './draft.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, child, list, obj, str } from './wire.ts'

/** The device's decision the panel's changes need; a device without it sees why, not a button. */
const MANAGE = 'daemon.update'
const LOGIN = 'agents.login'
const STATES: readonly string[] = PREP_STATES
/** Which steps stay in sight once every step has ended: a failure alone. */
const KEPT: { readonly [S in PrepState]: boolean } = {
  waiting: false,
  running: false,
  done: false,
  failed: true,
}
const SIGNED: Readonly<Record<string, SignInState>> = {
  authenticated: 'authenticated',
  unauthenticated: 'unauthenticated',
  not_required: 'not_required',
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

/** `_meta` naming the harness a sign-in call is for. */
function about(id: HarnessId) {
  return { _meta: { 'ai.localix/harness': { id } } }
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
    },
  ]
}

/** The daemon's states in which a harness starts: `ready`, and `outdated`, which still runs. */
const RUNS: readonly string[] = ['ready', 'outdated']

/**
 * Each harness that runs asked whether it is signed in and with which account (`auth/status`).
 * Every one is asked, not only those that sign in from the chat: an agent signed in by its own
 * CLI still says its plan and email. One that has no such call answers with an error, kept quiet.
 */
export function askAccounts(tx: Tx): void {
  if (denied(tx, LOGIN)) return
  for (const harness of tx.state.view.connection.harnesses) {
    if (RUNS.includes(harness.state)) {
      call(tx, 'auth/status', about(harness.id), { kind: 'signedIn', id: harness.id })
    }
  }
}

/** Opens the panel: the registry's list, and each harness asked for its sign-in. */
export function onCatalog(tx: Tx): void {
  askAccounts(tx)
  if (denied(tx, MANAGE)) {
    return put(tx, { catalog: 'failed', catalogError: 'This device may not add agents.' })
  }
  put(tx, { catalog: 'loading', catalogError: null })
  call(tx, '_ai.localix/harnesses/available', {}, { kind: 'catalog' })
}

export function onCatalogResult(tx: Tx, result: unknown): void {
  const available = list(obj(result), 'agents').flatMap(agentOf)
  put(tx, { catalog: 'ready', available, catalogError: null })
}

/** A daemon older than these methods answers that it has none (JSON-RPC's method not found). */
const NOT_OFFERED = -32601
const TOO_OLD = 'Update localixd to 0.3.0 or later to add agents here.'

export function onCatalogFailed(tx: Tx, error: CallError): void {
  const said = error.code === NOT_OFFERED ? TOO_OLD : error.message
  put(tx, { catalog: 'failed', catalogError: said })
}

/** Starts one change; a second while one runs is not sent (the daemon would queue it unseen). */
function begin(tx: Tx, id: HarnessId, action: AgentAction): boolean {
  if (agents(tx).busy) {
    log(tx, 'debug', `${action} ${id} waits: ${agents(tx).busy?.action} runs`)
    return false
  }
  put(tx, { busy: { id, action }, notes: [], failed: null })
  return true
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
  if (!begin(tx, id, 'signin')) return
  call(
    tx,
    'auth/login',
    { methodId: method, ...about(id) },
    { kind: 'agent', id, action: 'signin' },
  )
}

export function onSignOut(tx: Tx, id: HarnessId): void {
  if (!begin(tx, id, 'signout')) return
  call(tx, 'auth/logout', about(id), { kind: 'agent', id, action: 'signout' })
}

/** A change answered: the new harness list where it has one, the catalog's mark kept true. */
export function onAgentResult(tx: Tx, id: HarnessId, action: AgentAction, result: unknown): void {
  const answer = obj(result)
  if (action === 'add' || action === 'remove') {
    const harnesses = harnessViews(list(answer, 'harnesses'))
    harnessesChanged(tx, harnesses)
  }
  const notes = (Array.isArray(answer?.['notes']) ? answer['notes'] : []).filter(
    (note): note is string => typeof note === 'string',
  )
  const available = agents(tx).available.map((agent) =>
    agent.id === id && (action === 'add' || action === 'remove')
      ? { ...agent, added: action === 'add' }
      : agent,
  )
  put(tx, { busy: null, notes, available })
  if (action === 'signin') dropSignInAsks(tx, id)
  if (action === 'signin' || action === 'signout') {
    call(tx, 'auth/status', about(id), { kind: 'signedIn', id })
  }
}

export function onAgentFailed(tx: Tx, id: HarnessId, action: AgentAction, error: CallError): void {
  log(tx, 'warn', `${action} ${id} failed: ${error.message}`)
  if (action === 'signin') dropSignInAsks(tx, id)
  put(tx, { busy: null, failed: { id, message: error.message } })
}

/** One account as the harness said it; none without a label, which is all a person reads. */
function accountOf(entry: unknown): AccountView[] {
  const said = obj(entry)
  const label = str(said, 'label')
  if (!label) return []
  return [
    {
      label,
      active: bool(said, 'active') ?? false,
      email: str(said, 'email'),
      name: str(said, 'name'),
      organization: str(said, 'organization'),
    },
  ]
}

/** A harness's `auth/status` answer or update: its state, and its accounts while signed in. */
function signed(tx: Tx, id: HarnessId, status: Obj | null): void {
  const said = SIGNED[str(status, 'state') ?? ''] ?? 'unknown'
  const accounts = said === 'authenticated' ? list(status, 'accounts').flatMap(accountOf) : []
  put(tx, {
    signedIn: { ...agents(tx).signedIn, [id]: said },
    accounts: { ...agents(tx).accounts, [id]: accounts },
  })
}

export function onSignedIn(tx: Tx, id: HarnessId, result: unknown): void {
  signed(tx, id, obj(result))
}

/** What a harness said of its sign-in unasked, named by the daemon. */
export function onSignInChanged(tx: Tx, params: unknown): void {
  const said = obj(params)
  const id = harnessId(str(child(child(said, '_meta'), 'ai.localix/harness'), 'id') ?? '')
  if (!id) return log(tx, 'debug', 'a sign-in update for no harness')
  signed(tx, id, said)
}

export function onPreparing(tx: Tx, params: unknown): void {
  const said = obj(params)
  const steps = list(said, 'steps').flatMap(stepOf)
  // Once every step ended, only a failure is worth keeping in sight.
  const preparing = bool(said, 'done') ? steps.filter((step) => KEPT[step.state]) : steps
  put(tx, { preparing })
}
