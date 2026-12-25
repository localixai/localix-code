/**
 * The start on a phone (`?server=<state>`, TERM-182), each step of it the whole screen: the agent
 * chosen, the one wait at its parts and stopped, the agent's sign-in, ready; the same steps where a
 * new chat would be, on a computer with no agent; and the phone's server while it does not run, put
 * right again, and its sheet. Drawn on a server told here as the phone's shell tells it.
 */
import type { PhoneMoment } from '@localix-code/fixtures'
import {
  PHONE_MOMENTS,
  PHONE_OFFERED,
  phoneServersOf,
  signing,
  story,
} from '@localix-code/fixtures'
import {
  ComputerWays,
  createPageStore,
  FirstHint,
  PhoneStart,
  ServerHome,
  ServerRepair,
  ServerSheet,
  UiScope,
} from '@localix-code/ui'
import type { Keeper, KeeperTold } from '@localix-code/ui'
import { DraftScreen, ProjectChoice } from '@localix-code/ui/catalog'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

const none = () => undefined

/** A story's whole view state. */
type ViewState = ReturnType<typeof story>['state']
type AgentsView = ViewState['agents']

/** The agents the app offers before there is a server, the very ones it carries. */
const OFFERED = PHONE_OFFERED
const CLAUDE = OFFERED[1]

const storeOf = (view: ViewState) => {
  const store = createPageStore({ post: none, saved: null, save: none })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: view }] })
  return store
}

/** The start with the agent chosen or none, on a server at `moment` or before there is one. */
const start = (
  moment: PhoneMoment | null,
  on: { readonly chosen?: boolean; readonly view?: ViewState; readonly another?: boolean } = {},
) => {
  const server = moment === null ? null : PHONE_MOMENTS[moment]
  return (
    <PhoneStart
      servers={phoneServersOf(server ?? PHONE_MOMENTS.running)}
      server={server}
      store={on.view === undefined ? null : storeOf(on.view)}
      offered={OFFERED}
      wanted={on.chosen === false ? null : (CLAUDE?.id ?? null)}
      choice={none}
      computer={
        <>
          <FirstHint>Install Localix Code there and sign in. It appears here.</FirstHint>
          <ComputerWays />
        </>
      }
      back={on.another ? none : undefined}
      done={none}
    />
  )
}

/** What the server says of its agents: the chosen one here (`listed`), and `agents` changed. */
const saying = (listed: boolean, agents: Partial<AgentsView>): ViewState => {
  const { state } = story('agents', Date.now())
  const [first] = state.connection.harnesses
  const claude =
    first === undefined || CLAUDE === undefined
      ? []
      : [
          {
            ...first,
            id: CLAUDE.id,
            name: CLAUDE.name,
            icon: CLAUDE.icon,
            state: 'ready' as const,
            signIn: WAYS,
          },
        ]
  return {
    ...state,
    connection: { ...state.connection, phase: 'ready', harnesses: listed ? claude : [] },
    agents: { ...state.agents, busy: {}, preparing: [], signedIn: {}, failed: null, ...agents },
  }
}

const WAYS = [
  {
    id: 'subscription',
    name: 'Claude Subscription',
    description: 'Use Claude subscription',
    kind: 'agent' as const,
  },
  {
    id: 'console',
    name: 'Anthropic Console',
    description: 'Use Anthropic Console (API usage billing)',
    kind: 'agent' as const,
  },
]

const ids = (state: string) => (CLAUDE === undefined ? {} : { [CLAUDE.id]: state })
const BRINGING = {
  kind: 'install',
  harness: CLAUDE?.id ?? null,
  name: 'Claude Code',
  version: '2.1',
  state: 'running' as const,
  error: null,
  received: 103e6,
  size: 243e6,
}

const home = (moment: PhoneMoment, sheet = false) => {
  const server = PHONE_MOMENTS[moment]
  const servers = phoneServersOf(server)
  return (
    <>
      <ServerHome servers={servers} server={server} others={[]} pick={none} manage={none} />
      <ServerSheet
        servers={servers}
        server={server}
        open={sheet}
        close={none}
        repairing={none}
        another={none}
      />
    </>
  )
}

/** The new chat of a computer with `here` alone on it, signed out, its registry as `named` tells it. */
const agents = (named: string, change: (state: ViewState) => ViewState = (state) => state) => {
  const { state } = story(named, Date.now())
  const [first] = state.connection.harnesses
  if (first === undefined) return <p>No agent in {named}.</p>
  const here = { ...first, state: 'ready' }
  const shown = change({
    ...state,
    sessions: [],
    listing: 'complete',
    flags: {},
    connection: { ...state.connection, phase: 'ready', harnesses: [here] },
    agents: { ...state.agents, signedIn: { [here.id]: 'unauthenticated' }, cannotSay: [] },
  })
  const store = createPageStore({ post: none, saved: null, save: none })
  return (
    <UiScope state={shown} host={store.host} place="editor">
      <DraftScreen state={shown} />
    </UiScope>
  )
}

/** The middle of a computer's window with no project, its engine as the app's keeper tells it. */
const middle = (told: Partial<KeeperTold>) => {
  const says = { used: null, installing: null, failed: null, looking: true, ...told }
  const keeper = {
    told: () => Promise.resolve(says),
    watch: () => none,
    install: () => Promise.resolve(says),
  } as unknown as Keeper
  const { state } = story('agents', Date.now())
  const ready = says.used !== null
  const view: ViewState = {
    ...state,
    projects: [],
    sessions: [],
    listing: 'complete',
    flags: { 'first-agent.later': true },
    connection: { ...state.connection, phase: ready ? 'ready' : 'starting' },
  }
  const store = storeOf(view)
  return (
    <UiScope state={view} host={store.host} place="editor" slots={{ keeper }}>
      <ProjectChoice store={store} />
    </UiScope>
  )
}

/** Each state, by the name its frame's address gives it. */
export const SERVER_STATES: Readonly<
  Record<string, { readonly label: string; readonly draw: () => ReactNode }>
> = {
  choose: { label: 'Start, the agent', draw: () => start(null, { chosen: false }) },
  another: {
    label: 'Start, another server',
    draw: () => start(null, { chosen: false, another: true }),
  },
  linux: { label: 'Start, Linux comes', draw: () => start('unpacking') },
  agent: {
    label: 'Start, the agent comes',
    draw: () =>
      start('running', {
        view: saying(false, { busy: ids('add') as AgentsView['busy'], preparing: [BRINGING] }),
      }),
  },
  'no-room': { label: 'Start, stopped', draw: () => start('no-room') },
  account: {
    label: 'Start, its account',
    draw: () =>
      start('running', {
        view: saying(true, { signedIn: ids('unauthenticated') as AgentsView['signedIn'] }),
      }),
  },
  opened: {
    label: 'Start, its page opened',
    draw: () =>
      start('running', {
        view: saying(true, {
          busy: ids('signin') as AgentsView['busy'],
          signedIn: ids('unauthenticated') as AgentsView['signedIn'],
          waiting:
            CLAUDE === undefined
              ? null
              : { id: CLAUDE.id, url: 'https://claude.ai/login', message: '' },
        }),
      }),
  },
  ready: {
    label: 'Start, ready',
    draw: () =>
      start('running', {
        view: saying(true, { signedIn: ids('authenticated') as AgentsView['signedIn'] }),
      }),
  },
  agents: { label: 'A computer with no agent', draw: () => agents('agents') },
  'agents-coming': {
    label: 'A computer, its agent comes',
    draw: () => agents('agents-downloading'),
  },
  'agents-browser': {
    label: 'A computer, its agent signs in',
    draw: () =>
      agents(
        'agents',
        signing([
          'Opening browser to sign in…',
          'If the browser didn’t open, visit: https://claude.ai/oauth/authorize?state=1',
          'Paste code here if prompted >',
        ]),
      ),
  },
  'agents-device': {
    label: 'A computer, a code to type',
    draw: () =>
      agents(
        'agents',
        signing(['Visit https://github.com/login/device', 'Your one-time code: 1A2B-3C4D']),
      ),
  },
  'agents-menu': {
    label: 'A computer, its agent asks in its terminal',
    draw: () => agents('agents', signing(['Provider', '> OpenAI', '  Anthropic'])),
  },
  'agents-key': {
    label: 'A computer, a key to give',
    draw: () => agents('agents', signing(['Paste your API key:'])),
  },
  'agents-reading': {
    label: 'A computer, the list on its way',
    draw: () =>
      agents('agents', (state) => ({
        ...state,
        agents: { ...state.agents, catalog: 'loading', available: [] },
      })),
  },
  'agents-offline': {
    label: 'A computer, no network',
    draw: () =>
      agents('agents', (state) => ({
        ...state,
        agents: { ...state.agents, catalog: 'failed', available: [] },
      })),
  },
  engine: { label: 'A computer, its engine comes', draw: () => middle({ installing: '0.20.0' }) },
  'engine-failed': {
    label: 'A computer, its engine did not come',
    draw: () => middle({ looking: false, failed: 'The network could not be reached.' }),
  },
  project: {
    label: 'A computer, the first project',
    draw: () => middle({ looking: false, used: { from: 'kept' } }),
  },
  repair: {
    label: 'The server, repaired',
    draw: () => (
      <ServerRepair
        servers={phoneServersOf(PHONE_MOMENTS.unpacking)}
        server={PHONE_MOMENTS.unpacking}
        open={none}
      />
    ),
  },
  stopped: { label: 'The server, stopped', draw: () => home('stopped') },
  failed: { label: 'The server, failed', draw: () => home('failed') },
  sheet: { label: 'The server, its sheet', draw: () => home('stopped', true) },
}

export function drawServer(root: HTMLElement, state: string): void {
  root.className = 'lx-ground lx-viewport'
  const shown = SERVER_STATES[state]
  createRoot(root).render(shown ? shown.draw() : <p>No state {state}.</p>)
}
