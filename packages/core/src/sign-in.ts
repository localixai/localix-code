/**
 * Whether the agent the person is about to talk to is signed in, kept as the event model has it
 * (`view.agents.signedIn`), so the composer offers the sign-in before anything fails. Asked of an
 * agent once it is the one chosen (a new chat's agent, an opened chat's), unless already known;
 * its `auth/status` answers and updates keep it true after (`agents.ts`). An agent's answer that
 * it must be signed in first (ACP's `-32000`), to a prompt or to a new chat, is the same news:
 * it is signed out, not a failure of the chat.
 */
import type { HarnessId } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'

/** ACP's "authentication required": the agent must be signed in first. */
const AUTH_REQUIRED = -32000

/** The daemon's states in which a harness starts, and so can be asked. */
const RUNS: readonly string[] = ['ready', 'outdated']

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
  if (tx.state.view.connection.denied.includes('agents.login')) return
  const harness = tx.state.view.connection.harnesses.find((each) => each.id === id)
  if (!harness || !RUNS.includes(harness.state)) return
  // Marked as asked, so a second chat on it asks no more while the answer comes.
  setSignedIn(tx, id, 'unknown')
  call(tx, 'auth/status', { _meta: { 'ai.localix/harness': { id } } }, { kind: 'signedIn', id })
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
