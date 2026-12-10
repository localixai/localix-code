/**
 * The agents panel's scenes, and the localixd panel's (the daemon, its agents, the starred models):
 * open over the list with the registry's agents read, an agent being
 * installed with the daemon's step running, an agent added by its command, and a change that
 * failed.
 */
import type {
  AgentsView,
  LocalixAccountView,
  LogView,
  MachineView,
  RegistryAgentView,
} from '@localix-code/contracts'
import { harnessId, NO_ACCOUNT } from '@localix-code/contracts'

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

/** What a running localixd says of itself, started three hours before `now`. */
function machineAt(now: number): MachineView {
  return {
    version: '0.7.0',
    startedAt: new Date(now - 3 * 3600 * 1000).toISOString(),
    protocol: 5,
    pid: 4127,
    folder: '/Users/dev/.localixd',
    logFile: '/Users/dev/.localixd/daemon.log',
    socket: '/Users/dev/.localixd/daemon.sock',
    tcp: null,
    store: { format: 7, bytes: 184_320 },
    link: { state: 'up', url: 'https://remote.localix.ai' },
    program: { path: '/Users/dev/.localixd/bin/localixd', place: 'own' },
    restartable: true,
  }
}

/** A signed-in account with two devices, as localixd's trust log holds it. */
const ACCOUNT: LocalixAccountView = {
  state: 'signedIn',
  email: 'ana@example.com',
  name: 'Ana',
  attempt: null,
  standing: 'member',
  fingerprint: '4F2A-91C3-07BE-D58E',
  devices: [
    { id: 'a1'.repeat(16), name: 'Ana’s MacBook Pro', platform: 'macos', here: true },
    { id: 'b2'.repeat(16), name: 'build-box', platform: 'linux', here: false },
  ],
  requests: [],
  joining: null,
  problem: null,
}

function withAccount(now: number, account: LocalixAccountView): Story {
  const story = agentsStory(now, ACCOUNTS)
  return { ...story, state: { ...story.state, machine: machineAt(now), account }, screen: 'daemon' }
}

export const AGENTS_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'account-request': (now) =>
    withAccount(now, {
      ...ACCOUNT,
      requests: [{ rid: 'r'.repeat(22), name: 'Ana’s iPhone', platform: 'ios', ready: true }],
    }),
  account: (now) => withAccount(now, ACCOUNT),
  'account-signed-out': (now) => withAccount(now, NO_ACCOUNT),
  'account-signing-in': (now) =>
    withAccount(now, {
      ...NO_ACCOUNT,
      state: 'signingIn',
      attempt: { id: 'a', url: 'https://account.localix.ai/device', userCode: 'WDJB-MJHT' },
    }),
  'account-request-waiting': (now) =>
    withAccount(now, {
      ...ACCOUNT,
      requests: [{ rid: 'w'.repeat(22), name: 'MacBook Air', platform: 'macos', ready: false }],
    }),
  daemon: (now) => {
    const story = agentsStory(now, ACCOUNTS)
    return { ...story, state: { ...story.state, machine: machineAt(now) }, screen: 'daemon' }
  },
  'daemon-log': (now) => {
    const story = agentsStory(now, ACCOUNTS)
    const at = (ago: number) => new Date(now - ago * 1000).toISOString()
    const log: LogView = {
      following: true,
      missed: 0,
      lines: [
        { at: at(40), level: 'info', event: 'daemon.started', fields: { version: '0.7.0' } },
        { at: at(39), level: 'info', event: 'store.opened', fields: { format: '7' } },
        { at: at(30), level: 'info', event: 'client.connected', fields: { device: 'vscode' } },
        { at: at(22), level: 'warn', event: 'harness.slow_start', fields: { harness: 'codex' } },
        { at: at(9), level: 'info', event: 'session.created', fields: { harness: 'claude' } },
        { at: null, level: null, event: 'a line that was not an event', fields: {} },
        { at: at(2), level: 'error', event: 'link.lost', fields: { retry_in: '5s' } },
      ],
    }
    return { ...story, state: { ...story.state, machine: machineAt(now), log }, screen: 'daemon' }
  },
  agents: (now) => agentsStory(now, {}),
  'agents-accounts': (now) => agentsStory(now, ACCOUNTS),
  'agents-installing': (now) =>
    agentsStory(now, {
      busy: { [must(harnessId('kimi'))]: 'add' },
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
