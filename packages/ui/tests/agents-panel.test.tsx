/**
 * The agents panel, as a person uses it: opening it asks for the registry's list, an agent is added
 * by its button and removed by its (asked first), a harness signs in by its way, and what is done
 * or went wrong is said. One on the machine is not offered again; one being added shows progress.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'

import { dismissToast, toastNow } from '../src/toast/store.ts'
import { createRoot } from 'react-dom/client'

import type { AgentsView, HarnessView, Intent, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { confirm } from './support/dialog.ts'
import { pickEntry, press } from './support/press.ts'
import { AgentsPanel, harnessSaid } from '../src/home/agents-panel.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { Slots } from '../src/slots.tsx'
import { SlotsProvider } from '../src/slots.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    ResizeObserver: page.ResizeObserver,
    IntersectionObserver: page.IntersectionObserver,
    MutationObserver: page.MutationObserver,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  // The row's menu opens in motion; the test page draws no frames, so it opens at once.
  MotionGlobalConfig.skipAnimations = true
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
          install: 'a build for this computer',
          unavailable: null,
          added: true,
        },
      ],
      ...agents,
    },
  }
}

async function drawn(state: ViewState, posted: Intent[], slots: Slots = {}) {
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () => {
    root.render(
      <HostProvider value={recording(posted)}>
        <SlotsProvider value={slots}>
          <AgentsPanel state={state} />
        </SlotsProvider>
      </HostProvider>,
    )
  })
  return { element, root }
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
  await act(async () => press(element as unknown as Element, 'Add Other Agent'))
  // Remove is in the row's menu, behind its "⋯", and asked first.
  await act(async () => press(element as unknown as Element, 'Example Agent actions'))
  await act(async () => pickEntry('Remove…'))
  await act(async () => confirm('Remove'))
  expect(posted).toContainEqual({ type: 'agent.add', id: id('other-agent'), force: false })
  expect(posted).toContainEqual({ type: 'agent.remove', id: id('example-agent') })
  // One found on PATH is not ours to remove: its row has no menu.
  expect(
    (element as unknown as Element).querySelector('[aria-label="Found Agent actions"]'),
  ).toBeNull()
  await act(async () => root.unmount())
})

test('a harness signs in by its way', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(
    stateWith({ signedIn: { [id('example-agent')]: 'unauthenticated' } }),
    posted,
  )
  await act(async () => press(element as unknown as Element, 'Sign in to Example Agent'))
  expect(posted).toContainEqual({
    type: 'agent.signin',
    id: id('example-agent'),
    method: 'browser',
  })
  await act(async () => root.unmount())
})

test('what an agent asks while it signs in is shown under it and answered with no chat', async () => {
  const posted: Intent[] = []
  const ask = {
    kind: 'link' as const,
    id: 'k1' as never,
    message: 'Sign in to OpenRouter',
    url: 'https://openrouter.ai/auth?code=1',
  }
  const { element, root } = await drawn(
    stateWith({
      busy: { [id('example-agent')]: 'signin' },
      asking: { id: id('example-agent'), ask },
    }),
    posted,
  )
  expect(element.textContent).toContain('Sign in to OpenRouter')
  expect(element.textContent).toContain('https://openrouter.ai/auth?code=1')
  const link = (
    element as unknown as { querySelector: (s: string) => HTMLAnchorElement | null }
  ).querySelector('a[data-lx-asked]')
  await act(async () => link?.click())
  expect(posted).toContainEqual({
    type: 'answer',
    session: null,
    ask: ask.id,
    answer: { kind: 'accept' },
  })
  await act(async () => root.unmount())
})

test('what is being done is said; what failed is the page’s toast, not a line in the panel', async () => {
  const posted: Intent[] = []
  const busy = await drawn(stateWith({ busy: { [id('other-agent')]: 'add' } }), posted)
  expect(busy.element.textContent).toContain('Installing')
  await act(async () => busy.root.unmount())

  const failed = await drawn(
    stateWith({
      failed: { id: id('other-agent'), action: 'add', message: 'its build could not be fetched' },
      notes: ['Restart the chat to use it.'],
    }),
    posted,
  )
  // Under the agents, never over them: no row moves when the answer arrives.
  const text = failed.element.textContent ?? ''
  expect(text).not.toContain('its build could not be fetched')
  expect(toastNow()).toMatchObject({ text: 'its build could not be fetched', look: 'error' })
  dismissToast(toastNow()?.id ?? 0)
  expect(text.indexOf('Restart the chat to use it.')).toBeGreaterThan(
    text.indexOf('On This Computer'),
  )
  await act(async () => failed.root.unmount())
})

test('an agent of the registry already on the machine, by its id or its name, is not offered', async () => {
  const posted: Intent[] = []
  const state = stateWith({})
  const [first] = state.agents.available
  if (!first) throw new Error('no registry agent')
  const named = {
    ...first,
    id: id('found-agent-acp'),
    name: 'Found Agent',
    added: false,
  }
  const { element, root } = await drawn(
    { ...state, agents: { ...state.agents, available: [...state.agents.available, named] } },
    posted,
  )
  expect(() => press(element as unknown as Element, 'Add Found Agent')).toThrow()
  expect(() => press(element as unknown as Element, 'Add Other Agent')).not.toThrow()
  await act(async () => root.unmount())
})

test('an agent being added is on the machine at once, with its progress, and no longer offered', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(stateWith({ busy: { [id('other-agent')]: 'add' } }), posted)
  const machine = (element as unknown as Element).querySelector('.lx-agents-list')
  expect(machine?.textContent).toContain('Other Agent')
  expect(machine?.querySelector('[role="progressbar"]')).not.toBeNull()
  expect(() => press(element as unknown as Element, 'Add Other Agent')).toThrow()
  await act(async () => root.unmount())
})

/** One of the daemon's install steps for the agent being added. */
function step(state: 'done' | 'running') {
  return {
    kind: 'install',
    harness: id('other-agent'),
    name: 'Other Agent',
    version: '1.2.0',
    state,
    error: null,
  }
}

function bar(element: unknown) {
  return (element as Element).querySelector('[role="progressbar"]')
}

test('the install bar fills by the steps done, and moves before the first', async () => {
  const posted: Intent[] = []
  const half = await drawn(
    stateWith({
      busy: { [id('other-agent')]: 'add' },
      preparing: [{ ...step('done'), kind: 'runtime' }, step('running')],
    }),
    posted,
  )
  expect(bar(half.element)?.getAttribute('aria-valuenow')).toBe('50')
  expect(half.element.textContent).toContain('Installing Other Agent 1.2.0')
  await act(async () => half.root.unmount())

  const before = await drawn(stateWith({ busy: { [id('other-agent')]: 'add' } }), posted)
  expect(bar(before.element)?.getAttribute('aria-valuenow')).toBeNull()
  await act(async () => before.root.unmount())
})

test('adding an agent by its command is folded at the end, after the registry', async () => {
  const posted: Intent[] = []
  const { element, root } = await drawn(stateWith({}), posted)
  const text = element.textContent ?? ''
  expect(text.indexOf('Add by command')).toBeGreaterThan(text.indexOf('Add from the ACP Registry'))
  // Folded until asked for.
  expect(element.querySelector('[aria-label="Add this agent"]')).toBeNull()
  await act(async () => press(element as unknown as Element, 'Add by command'))
  // Nothing typed: Add waits.
  await act(async () => press(element as unknown as Element, 'Add this agent'))
  expect(posted.filter((intent) => intent.type === 'agent.define')).toEqual([])
  await act(async () => root.unmount())
})

test("the host's own way of adding agents stands after those on the machine, before the registry", async () => {
  const { element, root } = await drawn(stateWith({}), [], {
    agentsOffer: <section>Add to this phone</section>,
  })
  const text = element.textContent ?? ''
  expect(text.indexOf('Add to this phone')).toBeGreaterThan(text.indexOf('On This Computer'))
  expect(text.indexOf('Add to this phone')).toBeLessThan(text.indexOf('Add from the ACP Registry'))
  await act(async () => root.unmount())
})

test('a row says a state only when it is not ready, then the account or the sign-in', () => {
  const base = stateWith({}).agents
  const who = { label: 'Pro', active: true, email: 'a@b.c', name: null, organization: null }
  expect(harnessSaid(installed, base)).toBe('')
  expect(harnessSaid({ ...installed, state: 'starting' }, base)).toBe('Starting…')
  // The daemon's words are said as a person reads them; one it adds later, as it says it.
  expect(harnessSaid({ ...installed, state: 'missing' }, base)).toBe('Not installed')
  expect(harnessSaid({ ...installed, state: 'paused' }, base)).toBe('paused')
  const out = { ...base, signedIn: { [installed.id]: 'unauthenticated' as const } }
  expect(harnessSaid(installed, out)).toBe('Not signed in')
  const known = { ...base, accounts: { [installed.id]: [who] } }
  expect(harnessSaid(installed, known)).toBe('Pro · a@b.c')
})
