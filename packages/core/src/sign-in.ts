/**
 * Whether the agent the person is about to talk to is signed in, kept as the event model has it
 * (`view.agents.signedIn`), so the composer offers the sign-in before anything fails. Asked of an
 * agent once it is the one chosen (a new chat's agent, an opened chat's), unless already known;
 * its `auth/status` answers and updates keep it true after (`agents.ts`). An agent's answer that
 * it must be signed in first (ACP's `-32000`), to a prompt or to a new chat, is the same news:
 * it is signed out, not a failure of the chat.
 */
import type { HarnessId } from '@localix-code/contracts'
import { harnessRuns } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'

/** ACP's "authentication required": the agent must be signed in first. */
const AUTH_REQUIRED = -32000

/** `_meta` naming the harness a sign-in call is for. */
export const about = (id: HarnessId) => ({ _meta: { 'ai.localix/harness': { id } } })

/** Asks `id` how it stands (`auth/status`); `tries`, how often it already failed to answer. */
export function requestStatus(tx: Tx, id: HarnessId, tries = 0): void {
  call(tx, 'auth/status', about(id), { kind: 'signedIn', id, tries })
}

/** Whether `id` may be asked: this device may sign it in, and it runs. */
export function mayAsk(tx: Tx, id: HarnessId): boolean {
  const { denied, harnesses } = tx.state.view.connection
  if (denied.includes('agents.login')) return false
  const harness = harnesses.find((each) => each.id === id)
  return harness !== undefined && harnessRuns(harness)
}

function setSignedIn(tx: Tx, id: HarnessId, signedIn: 'unknown' | 'unauthenticated'): void {
  const agents = tx.state.view.agents
  emit(tx, {
    op: 'agents',
    agents: {
      ...agents,
      signedIn: { ...agents.signedIn, [id]: signedIn },
      accounts: { ...agents.accounts, [id]: [] },
    },
  })
}

/** Asks `id` whether it is signed in, once: a known answer is kept by its updates. */
export function askSignIn(tx: Tx, id: HarnessId | null): void {
  if (id === null || Object.hasOwn(tx.state.view.agents.signedIn, id)) return
  if (!mayAsk(tx, id)) return
  // Marked as asked, so a second chat on it asks no more while the answer comes.
  setSignedIn(tx, id, 'unknown')
  requestStatus(tx, id)
}

/**
 * Each agent that runs asked once (as the connection is ready, and as one comes or starts to
 * run), so whatever counts the agents signed in reads what each said, not that none was asked.
 */
export function askEverySignIn(tx: Tx): void {
  for (const harness of tx.state.view.connection.harnesses) askSignIn(tx, harness.id)
}

/** `id` answered that it must be signed in first; true when the code says so. */
export function wantsSignIn(tx: Tx, id: HarnessId | null, code: number | null): boolean {
  if (code !== AUTH_REQUIRED) return false
  if (id !== null) setSignedIn(tx, id, 'unauthenticated')
  return true
}
