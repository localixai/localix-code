/**
 * A new chat on a machine where no agent can run: there is nothing for a first prompt to start
 * (the daemon refuses it), so the new chat says what is needed and shows the agents panel in its
 * place, where one is added from the ACP registry and signed in. Once an agent runs, the usual
 * new chat comes back by itself.
 */
import type { HarnessView, ViewState } from '@localix-code/contracts'

import { AgentsPanel } from './agents-panel.tsx'

/** The daemon's states in which a harness starts: `ready`, and `outdated`, which still runs. */
const RUNS: readonly string[] = ['ready', 'outdated']

/** Whether a first prompt has an agent to start. */
export const canStartChat = (harnesses: readonly HarnessView[]): boolean =>
  harnesses.some((harness) => RUNS.includes(harness.state))

export function NoAgent({ state }: { readonly state: ViewState }) {
  return (
    <div className="lx-no-agent">
      <p className="lx-no-agent-head">Add a coding agent to start</p>
      <AgentsPanel state={state} />
    </div>
  )
}
