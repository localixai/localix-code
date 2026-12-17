/**
 * The machine's agents for any part of the ui that needs them beside its own props: each harness
 * localixd runs (`connection.harnesses`) and what is being done with them (`agents`: installs,
 * sign-ins, what a sign-in asks), and the new chat's model select (every agent's models). The model
 * picker reads them to say what an agent needs before its models can be chosen, and to offer, in a
 * chat that keeps its agent, the other agents' models for a new chat; the app provides them from
 * the view state.
 */
import type { AgentsView, HarnessView, OptionView } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import type { ReactNode } from 'react'
import { createContext, useContext, useMemo } from 'react'

export interface AgentsFacts {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
  /** The new chat's model select, every agent's models in it; null before localixd answers. */
  readonly draftModel: OptionView | null
  /** The models starred, as localixd keeps them for every client (`ViewState.favourites`). */
  readonly favourites: readonly string[]
  /** The computer's own name for itself (`ViewState.system`), for a host that lists no computers. */
  readonly computer?: string | null
}

const AgentsContext = createContext<AgentsFacts>({
  agents: EMPTY_STATE.agents,
  harnesses: [],
  draftModel: null,
  favourites: [],
  computer: null,
})

export function AgentsProvider(props: AgentsFacts & { readonly children: ReactNode }) {
  const { agents, harnesses, draftModel, favourites, children } = props
  const computer = props.computer ?? null
  const value = useMemo(
    () => ({ agents, harnesses, draftModel, favourites, computer }),
    [agents, harnesses, draftModel, favourites, computer],
  )
  return <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>
}

export function useAgents(): AgentsFacts {
  return useContext(AgentsContext)
}
