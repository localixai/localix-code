/**
 * The agents panel, as a person uses it: opening it asks for the registry's list, an agent of the
 * list is added by its button, one added from the registry is removed by its, a harness that signs
 * in is signed in by its way, and what is being done or went wrong is said in the panel.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { AgentsView, HarnessView, Intent, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsPanel } from '../src/home/agents-panel.tsx'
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
  signIn: [{ id: 'browser', name: 'Sign in with a browser', description: null, kind: 'agent' }],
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

function stateWith(agents: Partial<AgentsView>): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses: [installed, found] },
    agents: {
      ...EMPTY_STATE.agents,
      catalog: 'ready',
      available: [
        {
          id: id('other-agent'),
          name: 'Other Agent',
          version: '1.2.0',
          description: 'Another agent',
          icon: null,
          install: 'npm package, SHA-512 checked, run with node',
          unavailable: null,
          added: false,
        },
        {
          id: id('example-agent'),
          name: 'Example Agent',
          version: '2.0.0',
          description: null,
          icon: null,
          install: 'a build for this machine',
          unavailable: null,
          added: true,
        },
      ],
      ...agents,
    },
  }
}

async function drawn(state: ViewState, posted: Intent[]) {
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () => {
    root.render(
      <HostProvider value={recording(posted)}>
        <AgentsPanel state={state} />
      </HostProvider>,
    )
  })
  return { element, root }
}

type Found = { querySelector: (selector: string) => unknown; textContent: string | null }

/** The button whose accessible name is `name`, pressed as a click would. */
function press(element: Found, name: string) {
  const all = (
    element as unknown as { querySelectorAll: (s: string) => ArrayLike<unknown> }
  ).querySelectorAll('button')
  const button = Array.from(all).find(
    (each) => (each as HTMLButtonElement).getAttribute('aria-label') === name,
  ) as HTMLButtonElement | undefined
  if (!button) throw new Error(`no button named ${name}`)
  button.click()
}

test('opening the panel asks for the registry and each harness that signs in', async () => {
  const posted: Intent[] = []
  const { root } = await drawn(stateWith({ catalog: 'idle' }), posted)
  expect(posted).toContainEqual({ type: 'agents.catalog' })
  await act(async () => root.unmount())
})

test('an agent of the registry is added, one added from it removed', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(stateWith({}), posted)
  await act(async () => press(element as Found, 'Add Other Agent'))
  await act(async () => press(element as Found, 'Remove Example Agent'))
  expect(posted).toContainEqual({ type: 'agent.add', id: id('other-agent'), force: false })
  expect(posted).toContainEqual({ type: 'agent.remove', id: id('example-agent') })
  // One found on PATH is not ours to remove.
  expect(element.textContent).not.toContain('Remove Found Agent')
  await act(async () => root.unmount())
})

test('a harness signs in by its way', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(
    stateWith({ signedIn: { [id('example-agent')]: 'unauthenticated' } }),
    posted,
  )
  await act(async () => press(element as Found, 'Sign in to Example Agent'))
  expect(posted).toContainEqual({
    type: 'agent.signin',
    id: id('example-agent'),
    method: 'browser',
  })
  await act(async () => root.unmount())
})

test('what is being done and what failed is said', async () => {
  const posted: Intent[] = []
  const busy = await drawn(stateWith({ busy: { id: id('other-agent'), action: 'add' } }), posted)
  expect(busy.element.textContent).toContain('Installing')
  await act(async () => busy.root.unmount())

  const failed = await drawn(
    stateWith({ failed: { id: id('other-agent'), message: 'its build could not be fetched' } }),
    posted,
  )
  expect(failed.element.textContent).toContain('its build could not be fetched')
  await act(async () => failed.root.unmount())
})

test('an agent is added by its command from a form between the two lists', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(stateWith({}), posted)
  const text = element.textContent ?? ''
  expect(text.indexOf('Add by command')).toBeGreaterThan(text.indexOf('On this machine'))
  expect(text.indexOf('Add by command')).toBeLessThan(text.indexOf('Add from the ACP registry'))
  // Nothing typed: Add waits.
  await act(async () => press(element as Found, 'Add this agent'))
  expect(posted.filter((intent) => intent.type === 'agent.define')).toEqual([])
  await act(async () => root.unmount())
})
