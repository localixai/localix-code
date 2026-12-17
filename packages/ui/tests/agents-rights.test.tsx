/**
 * The agents page held to what this device may do on the computer: no act the machine would
 * refuse is offered (Remove… without managing the machine, Sign In, Sign Out… or Switch Account…
 * without signing agents in), and a device that may do neither is told so in one line, with
 * where that is changed. Switch Account… signs the agent out and opens its sign-in again: one way
 * at once (the core begins it on the sign-out's answer), several by opening their list once the
 * agent is signed out.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessView, Intent, SignInMethod, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsPanel } from '../src/home/agents-panel.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { confirm } from './support/dialog.ts'
import { openPage } from './support/page.ts'
import { pickEntry, press } from './support/press.ts'

const page = openPage()
beforeAll(() => {
  Object.assign(globalThis, {
    SVGElement: page.SVGElement,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => page.happyDOM.close())

const ID =
  harnessId('example-agent') ??
  (() => {
    throw new Error('id')
  })()
const WAY = (way: string): SignInMethod => ({
  id: way,
  name: way,
  description: null,
  kind: 'agent',
})

const agent = (ways: readonly string[]): HarnessView => ({
  id: ID,
  name: 'Example Agent',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: ways.map(WAY),
})

function stateOf(denied: readonly string[], ways: readonly string[] = ['browser']): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready', denied, harnesses: [agent(ways)] },
    agents: { ...EMPTY_STATE.agents, catalog: 'ready', signedIn: { [ID]: 'authenticated' } },
  }
}

function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

async function drawn(state: ViewState) {
  page.document.body.innerHTML = ''
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as Element)
  const posted: Intent[] = []
  const draw = (view: ViewState) =>
    act(async () =>
      root.render(
        <HostProvider value={recording(posted)}>
          <AgentsPanel state={view} />
        </HostProvider>,
      ),
    )
  await draw(state)
  const scope = element as unknown as Element
  const entries = () =>
    [...page.document.querySelectorAll('[role="menuitem"]')].map((each) => each.textContent)
  return { scope, posted, draw, entries, end: () => act(async () => root.unmount()) }
}

const MANAGE = 'daemon.update'
const LOGIN = 'agents.login'

test('a device that manages the machine has Sign Out…, Switch Account… and Remove…', async () => {
  const flow = await drawn(stateOf([]))
  await act(async () => press(flow.scope, 'Example Agent actions'))
  expect(flow.entries()).toEqual(['Sign Out…', 'Switch Account…', 'Remove…'])
  await flow.end()
})

test('a device that may not manage the machine is not offered Remove…', async () => {
  const flow = await drawn(stateOf([MANAGE]))
  await act(async () => press(flow.scope, 'Example Agent actions'))
  expect(flow.entries()).toEqual(['Sign Out…', 'Switch Account…'])
  await flow.end()
})

test('a device that may not sign agents in is offered no sign-in, nor out', async () => {
  const signedOut = stateOf([LOGIN])
  const flow = await drawn({
    ...signedOut,
    agents: { ...signedOut.agents, signedIn: { [ID]: 'unauthenticated' } },
  })
  expect(flow.scope.querySelector('[aria-label="Sign in to Example Agent"]')).toBeNull()
  await act(async () => press(flow.scope, 'Example Agent actions'))
  expect(flow.entries()).toEqual(['Remove…'])
  await flow.end()
})

test('a device that may do neither has no menu, and one line says where that changes', async () => {
  const flow = await drawn(stateOf([MANAGE, LOGIN]))
  expect(flow.scope.querySelector('[aria-label="Example Agent actions"]')).toBeNull()
  const text = flow.scope.textContent ?? ''
  expect(text).not.toContain('This device may not add agents.')
  expect(text).not.toContain('Add from the ACP Registry')
  expect(text).toContain('This device can use the agents here.')
  expect(text).toContain('Settings › Computers › this computer › Advanced › Devices')
  await flow.end()
})

test('Switch Account… asks first, then switches by the one way at once', async () => {
  const flow = await drawn(stateOf([]))
  await act(async () => press(flow.scope, 'Example Agent actions'))
  await act(async () => pickEntry('Switch Account…'))
  expect(flow.posted.filter((each) => each.type.startsWith('agent.'))).toEqual([])
  expect(page.document.body.textContent).toContain('signs this agent out')
  await act(async () => confirm('Switch Account'))
  expect(flow.posted).toContainEqual({ type: 'agent.switch', id: ID, method: 'browser' })
  await flow.end()
})

test('with several ways, Switch Account… signs out and opens their list once signed out', async () => {
  const state = stateOf([], ['browser', 'key'])
  const flow = await drawn(state)
  await act(async () => press(flow.scope, 'Example Agent actions'))
  await act(async () => pickEntry('Switch Account…'))
  await act(async () => confirm('Switch Account'))
  expect(flow.posted).toContainEqual({ type: 'agent.signout', id: ID })
  expect(flow.entries()).toEqual([])
  await flow.draw({ ...state, agents: { ...state.agents, signedIn: { [ID]: 'unauthenticated' } } })
  expect(flow.entries()).toEqual(['browser', 'key'])
  await flow.end()
})
