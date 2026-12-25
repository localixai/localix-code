/**
 * Where a start stands, from what is true: one wait for the computer and the agent together, "ready"
 * only for an agent that takes a message, and the same place found again after the app was closed.
 */
import type {
  AgentsView,
  HarnessView,
  PhoneServer,
  PhoneStep,
  ViewState,
} from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { expect, test } from 'bun:test'

import type { StartFacts } from '../src/first-run/start-line.ts'
import { startAt } from '../src/first-run/start-line.ts'

const CLAUDE = harnessId('claude-acp') as NonNullable<ReturnType<typeof harnessId>>
const HARNESS: HarnessView = {
  id: CLAUDE,
  name: 'Claude Code',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
}
const STEP = { kind: 'install', harness: CLAUDE, name: 'Claude Code', version: '2', error: null }

const step = (kind: PhoneStep['step'], state: PhoneStep['state']): PhoneStep => ({
  step: kind,
  label: kind,
  state,
  done: state === 'running' ? 0.4 : null,
  detail: null,
  why: null,
})
const RUNS: PhoneServer = {
  id: 'a',
  name: 'This phone',
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: { ubuntu: null, node: null, localixd: null },
}
const setup = (first: PhoneStep['state']) => ({
  steps: [step('system', first), step('localixd', 'waiting'), step('start', 'waiting')],
  share: 0,
})
const UNPACKS: PhoneServer = {
  ...RUNS,
  phase: 'installing',
  installed: false,
  job: setup('running'),
}
const NO_ROOM: PhoneServer = { ...UNPACKS, phase: 'failed', why: 'No room.', job: setup('failed') }

const viewOf = (agents: Partial<AgentsView>, harnesses: readonly HarnessView[] = []) =>
  ({
    connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses },
    agents: { ...EMPTY_STATE.agents, ...agents },
  }) satisfies Pick<ViewState, 'connection' | 'agents'>

const at = (over: Partial<StartFacts>) =>
  startAt({
    wanted: CLAUDE,
    name: 'Claude Code',
    carried: false,
    ahead: null,
    view: null,
    ...over,
  })
const on = (server: PhoneServer) => ({ ahead: { server } })
const coming = (over: Partial<StartFacts>) => {
  const now = at(over)
  if (now.at !== 'coming') throw new Error(now.at)
  return now
}

test('with nobody chosen, the choice, whatever the computer does meanwhile', () => {
  expect(at({ wanted: null }).at).toBe('choose')
  expect(at({ wanted: null, ...on(UNPACKS) }).at).toBe('choose')
})

test('the computer and the agent are one wait, and it only grows', () => {
  const linux = coming(on(UNPACKS))
  expect(linux.parts.map((part) => [part.name, part.at])).toEqual([
    ['Linux', 'running'],
    ['Localix', 'waiting'],
    ['Claude Code', 'waiting'],
  ])
  const answers = coming({ ...on(RUNS), view: viewOf({}) })
  const half = coming({
    ...on(RUNS),
    view: viewOf({
      busy: { [CLAUDE]: 'add' },
      preparing: [{ ...STEP, state: 'running', received: 100e6, size: 200e6 }],
    }),
  })
  expect(half.parts.map((part) => part.at)).toEqual(['done', 'done', 'running'])
  expect(half.parts.at(-1)?.said).toBe('Downloading 100 of 200 MB')
  expect(linux.share).toBeLessThan(answers.share)
  expect(answers.share).toBeLessThan(half.share)
})

test('a computer that runs is not "ready": the agent is asked for next, once', () => {
  expect(coming({ ...on(RUNS) }).asks).toBe(false)
  expect(coming({ ...on(RUNS), view: viewOf({}) }).asks).toBe(true)
  const busy = viewOf({ busy: { [CLAUDE]: 'add' } })
  expect(coming({ view: busy }).asks).toBe(false)
})

test('an agent the computer brings with it is no part to wait for', () => {
  const names = coming({ carried: true, ...on(UNPACKS) }).parts.map((p) => p.name)
  expect(names).toEqual(['Linux', 'Localix'])
})

test('what stopped says so, the computer before the agent', () => {
  const room = coming(on(NO_ROOM))
  expect(room.stopped?.what).toBe('computer')
  expect(room.parts.map((part) => part.at)).toEqual(['stopped', 'waiting', 'waiting'])
  const failed = { id: CLAUDE, action: 'add', message: 'npm is down' } as const
  const agent = coming({ view: viewOf({ failed }) })
  expect(agent.stopped).toEqual({ what: 'agent', why: 'npm is down' })
  expect(agent.asks).toBe(false)
})

test('then its account, or the program it lacks, and ready only once it takes a message', () => {
  const said = (signedIn: AgentsView['signedIn']) =>
    at({ view: viewOf({ signedIn }, [HARNESS]) }).at
  expect(said({ [CLAUDE]: 'unauthenticated' })).toBe('account')
  expect(said({ [CLAUDE]: 'authenticated' })).toBe('ready')
  expect(said({})).toBe('coming')
  const lacks = { ...HARNESS, state: 'missing' } as HarnessView
  expect(at({ view: viewOf({}, [lacks]) }).at).toBe('missing')
})
