/**
 * The picker's catalog with the machine's agents in it, not only the ones the model select names:
 * an agent signed out, being installed or not ready has a tab too, greyed, whose hint says what it
 * needs (its pane, `pane.ts`, offers it). The select's tabs come first in its order, then the other
 * agents as localixd lists them, then one being added that it does not list yet. Entries move onto
 * the new tabs, so a row of a greyed agent is greyed in a search as well. Pure.
 */
import type {
  AgentAction,
  AgentsView,
  HarnessView,
  RegistryAgentView,
  SignInState,
} from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'

import { notInstalled, stateSaid } from '../../home/harness-state.ts'
import type { Catalog, HarnessTab } from './model-catalog.ts'

/** The states a harness runs in. */
const RUNS: ReadonlySet<string> = new Set(['ready', 'outdated'])

const DOING: { readonly [A in AgentAction]: string } = {
  add: 'installing',
  remove: 'being removed',
  signin: 'signing in',
  signout: 'signing out',
}

const SIGNED_OUT: { readonly [S in SignInState]: boolean } = {
  authenticated: false,
  not_required: false,
  unauthenticated: true,
  unknown: false,
}

/** What keeps an agent's models from being chosen now; null when nothing does. */
function needOf(harness: HarnessView, agents: AgentsView): string | null {
  const action = busyWith(agents, harness.id)
  if (action !== null) return DOING[action]
  if (notInstalled(harness.state)) return stateSaid(harness.state)
  if (!RUNS.has(harness.state)) return `is ${harness.state}`
  if (SIGNED_OUT[agents.signedIn[harness.id] ?? 'unknown']) return 'sign in to choose a model'
  return null
}

function tabFor(
  harness: HarnessView,
  agents: AgentsView,
  named: HarnessTab | undefined,
): HarnessTab {
  const need = needOf(harness, agents)
  return {
    id: harness.id,
    name: harness.name,
    icon: harness.icon ?? named?.icon ?? null,
    available: need === null,
    hint: need === null ? null : `${harness.name}: ${need}`,
  }
}

const addingTab = (agent: RegistryAgentView): HarnessTab => ({
  id: agent.id,
  name: agent.name,
  icon: agent.icon,
  available: false,
  hint: `${agent.name}: installing`,
})

/** The catalog's tabs and entries with every agent of the machine, and what each needs. */
export function withAgents(
  catalog: Catalog,
  agents: AgentsView,
  harnesses: readonly HarnessView[],
  adding: RegistryAgentView | null,
): Catalog {
  const byId = new Map(harnesses.map((harness) => [harness.id as string, harness]))
  const named = catalog.tabs.map((tab) => {
    const harness = byId.get(tab.id)
    return harness ? tabFor(harness, agents, tab) : tab
  })
  const seen = new Set(named.map((tab) => tab.id))
  const others = harnesses
    .filter((harness) => !seen.has(harness.id))
    .map((harness) => tabFor(harness, agents, undefined))
  const last = adding && !seen.has(adding.id) && !byId.has(adding.id) ? [addingTab(adding)] : []
  const tabs = [...named, ...others, ...last]
  const tabOf = new Map(tabs.map((tab) => [tab.id, tab]))
  const entries = catalog.entries.map((entry) => ({
    ...entry,
    tab: tabOf.get(entry.tab.id) ?? entry.tab,
  }))
  const current = entries.find((entry) => entry.value === catalog.current?.value) ?? null
  return { tabs, entries, current }
}
