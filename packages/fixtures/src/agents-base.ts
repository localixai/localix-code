/**
 * The agents panel open over the list, as every scene of the agents starts (`agentsStory`): the
 * registry's agents read, one agent signed out, and what the scene changes over them.
 */
import type { AgentsView, RegistryAgentView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { listState, must } from './fixtures.ts'
import type { Story } from './story-types.ts'

const REGISTRY: readonly RegistryAgentView[] = [
  {
    id: must(harnessId('kimi')),
    name: 'Kimi CLI',
    version: '0.9.2',
    description: 'A coding agent in the terminal.',
    icon: null,
    install: 'a build for this machine, SHA-256 checked',
    unavailable: null,
    added: false,
  },
  {
    id: must(harnessId('goose')),
    name: 'Goose',
    version: '1.14.0',
    description: 'An open agent that runs tools on your machine.',
    icon: null,
    install: 'npm package, SHA-512 checked, run with node',
    unavailable: null,
    added: false,
  },
  {
    id: must(harnessId('fast-agent')),
    name: 'fast-agent',
    version: '0.3.4',
    description: 'Agents and workflows from a few lines of Python.',
    icon: null,
    install: null,
    unavailable: 'only a Python package (uvx): its dependencies are not pinned by a hash',
    added: false,
  },
]

/** The agents panel open over the list, with the registry's agents read and these changes. */
export function agentsStory(now: number, agents: Partial<AgentsView>): Story {
  const state = listState(now)
  return {
    state: {
      ...state,
      agents: {
        ...state.agents,
        catalog: 'ready',
        available: REGISTRY,
        signedIn: { [must(harnessId('claude'))]: 'unauthenticated' },
        accounts: {},
        ...agents,
      },
    },
    route: { kind: 'home' },
    beats: [],
    screen: 'agents',
  }
}
