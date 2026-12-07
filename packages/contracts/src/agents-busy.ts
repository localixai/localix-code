/**
 * Reading `AgentsView.busy`, what is being done to each agent, as the ui draws it: an agent's own
 * change, and the one install or removal the daemon runs at a time (a button that would start a
 * second waits for it).
 */
import type { HarnessId } from './brand.ts'
import { harnessId } from './brand.ts'
import type { AgentAction, AgentsView } from './state.ts'

/** Which changes the daemon runs one at a time across agents. */
const INSTALLS: { readonly [A in AgentAction]: boolean } = {
  add: true,
  remove: true,
  signin: false,
  signout: false,
}

/** What is being done to `id` now; null when nothing is. */
export function busyWith(agents: AgentsView, id: HarnessId): AgentAction | null {
  return agents.busy[id] ?? null
}

/** The agent being installed or removed now, and which; null when none is. */
export function installRunning(
  agents: AgentsView,
): { readonly id: HarnessId; readonly action: AgentAction } | null {
  for (const [key, action] of Object.entries(agents.busy)) {
    const id = harnessId(key)
    if (id && action && INSTALLS[action]) return { id, action }
  }
  return null
}
