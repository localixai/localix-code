/**
 * What the page knows of each agent's sign-in, so that its row always has a word and a way on.
 * The `initialize` answer names a harness without its ways to sign in or the program it needs:
 * those are asked of the daemon (`_ai.localix/harnesses/list`) as the connection is ready (again
 * after the daemon restarted), as the panel opens and on the person's press, and taken for the
 * harnesses this device was given. Each running agent is asked how it stands (`auth/status`),
 * which starts one not running, and a started agent tells its ways (`harnesses/changed`). An agent
 * that answers no status is marked as one that cannot say; an agent's own sign-in it answered is
 * followed by what it says after, or that it says nothing (`signInEnded`). Harnesses are opaque
 * data: nothing branches on one (S21).
 */
import type { AccountView, AgentsView, HarnessId, SignInState } from '@localix-code/contracts'

import { harnessViews } from './daemon.ts'
import { fetchDraft, harnessesChanged } from './draft.ts'
import { askSignIn, mayAsk, requestStatus } from './sign-in.ts'
import { onSignInChecked } from './sign-in-terminal.ts'
import type { Answers } from './answers.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, list, metaOf, obj, str } from './wire.ts'
import { harnessId } from '@localix-code/contracts'

const SIGNED: Readonly<Record<string, SignInState>> = {
  authenticated: 'authenticated',
  unauthenticated: 'unauthenticated',
  not_required: 'not_required',
}

const agents = (tx: Tx): AgentsView => tx.state.view.agents

function put(tx: Tx, change: Partial<AgentsView>): void {
  emit(tx, { op: 'agents', agents: { ...agents(tx), ...change } })
}

/** Asks `id` how it stands, where this device may sign it in and it runs. */
function askStatus(tx: Tx, id: HarnessId): void {
  if (mayAsk(tx, id)) requestStatus(tx, id)
}

/**
 * Each harness that runs asked whether it is signed in and with which account (`auth/status`).
 * Every one is asked, not only those that sign in from the chat: an agent signed in by its own
 * CLI still says its plan and email.
 */
export function askAccounts(tx: Tx): void {
  for (const harness of tx.state.view.connection.harnesses) askStatus(tx, harness.id)
}

/** Asks the daemon for every harness's ways and the program it needs. */
export function askHarnesses(tx: Tx): void {
  call(tx, '_ai.localix/harnesses/list', {}, { kind: 'harnesses' })
}

/** The connection is ready, the first time or after the daemon restarted. */
export function askAgentsAnew(tx: Tx): void {
  askHarnesses(tx)
  for (const harness of tx.state.view.connection.harnesses) {
    // One not asked yet is marked asked, so the chat's own ask does not ask twice.
    if (Object.hasOwn(agents(tx).signedIn, harness.id)) askStatus(tx, harness.id)
    else askSignIn(tx, harness.id)
  }
}

/** The model picker opened: the machine checks every agent again now (commands on its PATH,
 *  their versions) and answers the list, taken as `harnesses/list`'s is. */
export function onAgentsRefresh(tx: Tx): void {
  call(tx, '_ai.localix/harnesses/refresh', {}, { kind: 'harnesses' })
}

/** The person asks one agent again: its ways, and how it stands. */
export function onAgentCheck(tx: Tx, id: HarnessId): void {
  askHarnesses(tx)
  askStatus(tx, id)
}

/** The daemon's harnesses, taken for those this device was given (`initialize` named them). */
function onHarnessesListed(tx: Tx, result: unknown): void {
  const told = new Map(harnessViews(list(obj(result), 'harnesses')).map((each) => [each.id, each]))
  const mine = tx.state.view.connection.harnesses
  harnessesChanged(
    tx,
    mine.map((harness) => told.get(harness.id) ?? harness),
  )
}

function onHarnessesUnlisted(tx: Tx, message: string): void {
  log(tx, 'debug', `the harnesses could not be listed: ${message}`)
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

const without = (ids: readonly HarnessId[], id: HarnessId) => ids.filter((each) => each !== id)

/** Those that cannot say how they stand, `id` among them: one that answers that it does not know is
 *  asked no more than one that does not answer, and nothing waits on its word. */
const silent = (tx: Tx, id: HarnessId): readonly HarnessId[] => [
  ...without(agents(tx).cannotSay, id),
  id,
]

/** What came of `id`'s own sign-in once it said how it stands, or that it cannot. */
function ended(tx: Tx, id: HarnessId, agent: 'said' | 'silent'): AgentsView['signInEnded'] {
  const now = agents(tx).signInEnded
  return now?.id === id && now.agent === 'asked' ? { ...now, agent } : now
}

/** A harness's `auth/status` answer or update: its state, and its accounts while signed in. */
function signed(tx: Tx, id: HarnessId, status: Obj | null): void {
  const said = SIGNED[str(status, 'state') ?? ''] ?? 'unknown'
  const accounts = said === 'authenticated' ? list(status, 'accounts').flatMap(accountOf) : []
  const before = standing(tx, id)
  put(tx, {
    signedIn: { ...agents(tx).signedIn, [id]: said },
    accounts: { ...agents(tx).accounts, [id]: accounts },
    cannotSay: said === 'unknown' ? silent(tx, id) : without(agents(tx).cannotSay, id),
    signInEnded: ended(tx, id, 'said'),
  })
  // Another account is offered other models: the new chat's are asked again at once, so a picker
  // open over the sign-in never goes on showing what the agent offered with none.
  if (before !== null && before !== standing(tx, id)) fetchDraft(tx)
}

/** How `id` stands, in one word to compare: its state with its accounts; null while not known. */
function standing(tx: Tx, id: HarnessId): string | null {
  const { signedIn, accounts } = agents(tx)
  const state = signedIn[id] ?? 'unknown'
  return state === 'unknown'
    ? null
    : [state, ...(accounts[id] ?? []).map((each) => each.label)].join('\n')
}

function onSignedIn(tx: Tx, id: HarnessId, result: unknown): void {
  signed(tx, id, obj(result))
}

/** The daemon's internal error: the agent did not start or answer in its time, nothing it said. */
const NOT_IN_TIME = -32603

/** How often an agent that gave no word yet is asked again. Its first start after its install is a
 *  long one (the system checks a program it never ran), and it may outlast the daemon's limit or
 *  the agent's own, which then answers that it does not know, and knows a moment later. */
const ASKED_AGAIN = 3

/**
 * Asks `id` once more where it gave no word yet; whether it did. An agent slow to start is not one
 * that cannot say: taken for that, it would pass for ready and be signed out a moment later.
 */
function askedAgain(tx: Tx, id: HarnessId, tries: number, why: string): boolean {
  if (tries >= ASKED_AGAIN || !mayAsk(tx, id)) return false
  log(tx, 'debug', `${id} is asked again how it stands: ${why}`)
  requestStatus(tx, id, tries + 1)
  return true
}

/** `id` answered no status (an agent without the call): it cannot say how it stands. */
function onSignInUnsaid(tx: Tx, id: HarnessId, message: string): void {
  log(tx, 'debug', `${id}'s sign-in is not known: ${message}`)
  put(tx, { cannotSay: silent(tx, id), signInEnded: ended(tx, id, 'silent') })
}

/** What a harness said of its sign-in unasked, named by the daemon. */
export function onSignInChanged(tx: Tx, params: unknown): void {
  const said = obj(params)
  const named = metaOf('AuthStatusUpdateNotification', said, 'ai.localix/harness')
  const id = harnessId(named?.id ?? '')
  if (!id) return log(tx, 'debug', 'a sign-in update for no harness')
  signed(tx, id, said)
}

/** `id`'s own sign-in by `method` was answered without an error: how it stands is asked. */
export function signInAnswered(tx: Tx, id: HarnessId, method: string): void {
  put(tx, { signInEnded: { id, method, agent: 'asked' } })
}

/** What came of `id`'s sign-in is put away: Done, or a new change on it. */
export function forgetEnded(tx: Tx, id: HarnessId): void {
  if (agents(tx).signInEnded?.id === id) put(tx, { signInEnded: null })
}

/** The daemon's answers this module reads: the harnesses' list, and an agent's own word. */
export const AGENT_WORD_ANSWERS: Pick<Answers, 'harnesses' | 'signedIn'> = {
  harnesses: {
    ok: (tx, _tag, result) => onHarnessesListed(tx, result),
    fail: (tx, _tag, error) => onHarnessesUnlisted(tx, error.message),
  },
  signedIn: {
    ok: (tx, tag, result) => {
      const said = SIGNED[str(obj(result), 'state') ?? '']
      if (said === undefined && askedAgain(tx, tag.id, tag.tries, 'it does not know yet')) return
      onSignedIn(tx, tag.id, result)
      onSignInChecked(tx, tag.id, 'said')
    },
    fail: (tx, tag, error) => {
      if (error.code === NOT_IN_TIME && askedAgain(tx, tag.id, tag.tries, error.message)) return
      onSignInUnsaid(tx, tag.id, error.message)
      onSignInChecked(tx, tag.id, 'silent')
    },
  },
}
