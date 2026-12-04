/**
 * The agents panel's scenes: open over the list with the registry's agents read, an agent being
 * installed with the daemon's step running, an agent added by its command, and a change that
 * failed.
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
function agentsStory(now: number, agents: Partial<AgentsView>): Story {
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

/** Accounts as the harnesses said them: a plan and an email, and one that says only its plan. */
const ACCOUNTS: Partial<AgentsView> = {
  signedIn: {
    [must(harnessId('claude'))]: 'authenticated',
    [must(harnessId('codex'))]: 'authenticated',
  },
  accounts: {
    [must(harnessId('claude'))]: [
      {
        label: 'Claude Max',
        active: true,
        email: 'dev@example.com',
        name: null,
        organization: null,
      },
    ],
    [must(harnessId('codex'))]: [
      { label: 'ChatGPT Plus', active: true, email: null, name: null, organization: null },
    ],
  },
}

export const AGENTS_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  agents: (now) => agentsStory(now, {}),
  'agents-accounts': (now) => agentsStory(now, ACCOUNTS),
  'agents-installing': (now) =>
    agentsStory(now, {
      busy: { id: must(harnessId('kimi')), action: 'add' },
      preparing: [
        {
          kind: 'install',
          harness: must(harnessId('kimi')),
          name: 'Kimi CLI',
          version: '0.9.2',
          state: 'running',
          error: null,
        },
      ],
    }),
  'agents-own-added': (now) => {
    const story = agentsStory(now, {})
    const connection = story.state.connection
    const own = {
      id: must(harnessId('llx')),
      name: 'Localix CLI',
      state: 'ready',
      icon: null,
      source: 'config',
      removable: true,
      signIn: [],
    } as const
    return {
      ...story,
      state: {
        ...story.state,
        connection: { ...connection, harnesses: [...connection.harnesses, own] },
      },
    }
  },
  'agents-failed': (now) =>
    agentsStory(now, {
      failed: { id: must(harnessId('kimi')), message: 'kimi: its build could not be fetched' },
    }),
}
