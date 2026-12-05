/**
 * The agents panel, as a person uses it: opening it asks for the registry's list, an agent of the
 * list is added by its button, one added from the registry is removed by its, a harness that signs
 * in is signed in by its way, and what is being done or went wrong is said in the panel.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessView, Intent, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { canStartChat, NoAgent } from '../src/home/no-agent.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const id = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

const installed: HarnessView = {
  id: id('example-agent'),
  name: 'Example Agent',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [
    {
      id: 'browser',
      name: 'Sign in with a browser',
      description: null,
      kind: 'agent',
      command: null,
    },
  ],
}

const found: HarnessView = {
  id: id('found-agent'),
  name: 'Found Agent',
  state: 'ready',
  icon: null,
  source: 'detected',
  removable: false,
  signIn: [],
}

const missing: HarnessView = { ...found, id: id('gone-agent'), state: 'missing' }

function bare(harnesses: readonly HarnessView[]): ViewState {
  return { ...EMPTY_STATE, connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses } }
}

// A machine where no agent can run: a new chat cannot start, and saying "Refused: Invalid params"
// after the first prompt told the person nothing. The new chat offers to add one instead.
test('a chat can start with an agent that runs, and not with none or only missing ones', () => {
  expect(canStartChat([])).toBe(false)
  expect(canStartChat([missing])).toBe(false)
  expect(canStartChat([missing, installed])).toBe(true)
  expect(canStartChat([{ ...installed, state: 'outdated' }])).toBe(true)
})

test('with no agent that runs, the new chat offers the agents to add', async () => {
  const posted: Intent[] = []
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording(posted)}>
        <NoAgent state={bare([missing])} />
      </HostProvider>,
    )
  })
  expect(root.textContent).toContain('Add a coding agent to start')
  expect(root.textContent).toContain('Add from the ACP registry')
  expect(posted).toContainEqual({ type: 'agents.catalog' })
})
