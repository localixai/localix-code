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

/** A small picture, as localixd keeps an account's: a `data:` URL of a PNG. */
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAACOklEQVR42s3W51JTQRjG8efC/OAnxIqKoGJXQKTYkBAICZAQCCEhJESKIKaQEKIoUhRRFEVsNJEqyD1wCR5mZ5wMzuZkdpdlZ/4X8PtwzrsP0uKBtP7AoVgwPRY63Bc6Eg0fjfYei0SORyIneqMZ4b6T4dipUOx0sD8zGD8TiGcFnmY9eZbdM3C2Z+Dc4+fnu1/kdA9e6Bq82PXy0qOhy51DVzqHr3aMXGsfvd4+eqPtVW7b69yHY3n+sXz/m5ut4wW+8Vu+t4Xed0XeieKWiRLP+9ueD3eaJ++6J++5P953fYJSmlLXFJTSlDZNQSnNA+dnKKUpc05DKY2hcRpKacodX6CUxuj4CqU0FQ3foJSmUgOJ1WyvxmmlojHVf4ccDUlXU2X/AWkaUnKN2T4DmRpSEo2lbgaSNSSapto2C/5/igFE09TY5sD/hzOAaJpaqwbivjcMIJrGap0H//VjANE01toF8N9iBhBNY6v5Cf6XgQFE09RpIP53igFE09irF8H/ajKAaJp6yy8IecNFaRosSxC1KIRoHOYlCNw3/JpG8zLEri1OjbNqBXu3/ZJcP5qmybQCpTQu0ypEaQ4czEml5Bp35Rr4NSlSEqNpmivWwaNhoCT2v8ajgfZLQ9qlaTH+BoNGCCWxfxqvcQP7riERjbd8EypoSJrGZ9iE/O+GlqZpNfyBIhqSv2wL6mhI2LvrxwhSSrMDEvhOiQEppdkB6S4K2SDdfSMbpLu2ZIN0t59skO4SlQz6C0/UGhQIOh1vAAAAAElFTkSuQmCC'

/** A signed-in account with two devices, as localixd's trust log holds it. */
const ACCOUNT: LocalixAccountView = {
  state: 'signedIn',
  email: 'ana@example.com',
  name: 'Ana',
  login: 'ana',
  picture: PICTURE,
  issuer: 'https://id.localix.ai',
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
  // A copy: `NO_ACCOUNT` itself is an account localixd has said nothing of yet.
  'account-signed-out': (now) => withAccount(now, { ...NO_ACCOUNT }),
  'account-signing-in': (now) =>
    withAccount(now, {
      ...NO_ACCOUNT,
      state: 'signingIn',
      attempt: { id: 'a', url: 'https://id.localix.ai/device', userCode: 'WDJB-MJHT' },
    }),
  'account-request-waiting': (now) =>
    withAccount(now, {
      ...ACCOUNT,
      requests: [{ rid: 'w'.repeat(22), name: 'MacBook Air', platform: 'macos', ready: false }],
    }),
  // The account at the foot of the chats: with its picture, without one, signed out, waiting.
  'chats-account': (now) => ({ ...withAccount(now, ACCOUNT), screen: 'history' }),
  'chats-account-initial': (now) => ({
    ...withAccount(now, { ...ACCOUNT, picture: null }),
    screen: 'history',
  }),
  'chats-signed-out': (now) => ({ ...withAccount(now, { ...NO_ACCOUNT }), screen: 'history' }),
  'chats-signing-in': (now) => ({
    ...withAccount(now, {
      ...NO_ACCOUNT,
      state: 'signingIn',
      attempt: { id: 'a', url: 'https://id.localix.ai/device', userCode: null },
    }),
    screen: 'history',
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
    // An agent of the person's own, by a name no listed agent has.
    const own = {
      id: must(harnessId('build-agent')),
      name: 'Build Agent',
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
