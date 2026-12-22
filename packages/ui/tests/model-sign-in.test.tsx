/**
 * Choosing a model of an agent that is signed out, as a person does it: the picker opens on that
 * agent's tab with its sign-in in place of the models, a way starts it, the wait for the browser
 * says so with the page to open again, and Cancel stops it, in the picker. Add is the rail's last
 * tab and offers the registry there.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type {
  AgentsView,
  HarnessView,
  Intent,
  OptionView,
  SignInRunState,
  SignInTerminal,
  TerminalRow,
} from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsProvider } from '../src/agents-context.tsx'
import { ModelPanel } from '../src/composer/model/model-panel.tsx'
import { toolbarPlan } from '../src/composer/picker-face.ts'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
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
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const must = <T,>(value: T | null): T => {
  if (value === null) throw new Error('missing')
  return value
}

const CLI = must(harnessId('localix-cli'))
const SESSION = must(sessionId('6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'))

const cli: HarnessView = {
  id: CLI,
  name: 'Localix CLI',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [
    {
      id: 'openrouter',
      name: 'OpenRouter',
      description: 'In the browser',
      kind: 'agent',
    },
    {
      id: 'openrouter-key',
      name: 'OpenRouter key',
      description: null,
      kind: 'agent',
    },
  ],
}

const MODEL: OptionView = {
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value: 'localix-cli',
  choices: {
    groups: [
      {
        id: 'localix-cli',
        name: 'Localix CLI',
        values: [{ value: 'localix-cli', name: 'Localix CLI', description: null, provider: null }],
      },
    ],
  },
}

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

function picker(agents: AgentsView, harness: HarnessView = cli) {
  const posted: Intent[] = []
  const root = document.createElement('div')
  document.body.append(root)
  const drawn = createRoot(root)
  const face = must(toolbarPlan([MODEL], { harnesses: [harness], own: null }).model)
  const draw = (now: AgentsView) =>
    act(() =>
      drawn.render(
        <HostProvider value={recording(posted)}>
          <SlotsProvider value={{}}>
            <AgentsProvider agents={now} harnesses={[harness]} draftModel={null} favourites={[]}>
              <ModelPanel session={SESSION} face={face} favourites={[]} close={() => undefined} />
            </AgentsProvider>
          </SlotsProvider>
        </HostProvider>,
      ),
    )
  draw(agents)
  const text = () => root.textContent ?? ''
  const button = (name: string) =>
    [...root.querySelectorAll('button')].find(
      (each) => each.getAttribute('aria-label') === name || each.textContent === name,
    )
  return { posted, root, text, button, draw }
}

const signedOut: AgentsView = { ...EMPTY_STATE.agents, signedIn: { [CLI]: 'unauthenticated' } }

test('a signed-out agent’s tab shows its sign-in in place of its models', () => {
  const { text, button, posted } = picker(signedOut)
  expect(text()).toContain('Sign in to choose a model of Localix CLI.')
  expect(text()).toContain('In the browser')
  act(() => button('Sign in with OpenRouter')?.click())
  expect(posted).toContainEqual({ type: 'agent.signin', id: CLI, method: 'openrouter' })
})

test('the wait for the browser says so, opens the page again, and is cancelled here', () => {
  const waiting: AgentsView = {
    ...signedOut,
    busy: { [CLI]: 'signin' },
    waiting: { id: CLI, url: 'https://openrouter.ai/auth?x=1', message: '' },
  }
  const { text, root, button, posted } = picker(waiting)
  expect(text()).toContain('Waiting for you to finish there')
  const again = [...root.querySelectorAll('a')].find((each) => each.textContent === 'Open Again')
  expect(again?.getAttribute('href')).toBe('https://openrouter.ai/auth?x=1')
  act(() => button('Cancel')?.click())
  expect(posted).toContainEqual({ type: 'agent.signin.cancel', id: CLI })
})

test('a failed sign-in says why above its ways; a cancelled one says nothing', () => {
  const failed = picker({
    ...signedOut,
    failed: { id: CLI, action: 'signin', message: 'The browser did not come back in time' },
  })
  expect(failed.text()).toContain('The browser did not come back in time')
  const cancelled = picker(signedOut)
  expect(cancelled.root.querySelector('[role="alert"]')).toBeNull()
})

/** The agent signing in by its own program, which the daemon runs: its terminal as the view has it. */
const TERMINAL_WAY = {
  id: 'cli',
  name: 'In a terminal',
  description: null,
  kind: 'terminal' as const,
}
const withProgram: HarnessView = { ...cli, signIn: [...cli.signIn, TERMINAL_WAY] }

const row = (text: string): TerminalRow =>
  text === '' ? [] : [{ x: 0, text, look: null, wide: false }]

/** The program's terminal at `state`, its screen these rows, the cursor on the second row. */
function program(rows: string[], state: SignInRunState): SignInTerminal {
  return {
    id: CLI,
    method: 'cli',
    state,
    screen: {
      cols: 46,
      rows: rows.length,
      lines: rows.map(row),
      wrapped: rows.map(() => false),
      cursor: { x: 2, y: 1, shape: 'block', blinking: false },
      colors: null,
      alternate: false,
      found: null,
    },
  }
}

const RUNNING: SignInRunState = { at: 'running', terminal: 't-1' }
const shownWith = (terminal: SignInTerminal | null) =>
  picker({ ...signedOut, terminal }, withProgram)

test('a program way is asked of the daemon like every way, in the picker', () => {
  const { button, posted } = shownWith(null)
  act(() => button('Sign in with In a terminal')?.click())
  expect(posted).toContainEqual({ type: 'agent.signin', id: CLI, method: 'cli' })
})

test('the program’s screen shows in place, with the cursor where it is', () => {
  const { root } = shownWith(program(['Provider', '> OpenAI', '  Anthropic'], RUNNING))
  const shown = root.querySelector('[aria-label="Sign-in program"]')
  expect(shown?.textContent).toContain('> OpenAI')
  expect(shown?.textContent).toContain('Anthropic')
  expect(root.querySelector('.lx-signin-cursor')?.textContent).toBe('O')
})

test('the keys a phone lacks and typed text go into the program; Cancel closes it', () => {
  const { root, button, posted } = shownWith(program(['Provider', '> OpenAI'], RUNNING))
  act(() => root.querySelector<HTMLElement>('[aria-label="Down"]')?.click())
  const sent = posted.filter((intent) => intent.type === 'agent.signin.keys')
  expect(sent).toEqual([
    {
      type: 'agent.signin.keys',
      id: CLI,
      keys: [
        {
          type: 'key',
          code: 'ArrowDown',
          text: null,
          mods: { shift: false, ctrl: false, alt: false, meta: false },
          optionMeta: false,
        },
      ],
    },
  ])
  expect(root.querySelector('[aria-label="Type into the sign-in program"]')).not.toBeNull()
  act(() => button('Cancel')?.click())
  expect(posted).toContainEqual({ type: 'agent.signin.cancel', id: CLI })
})

test('a key pressed on the focused screen goes into the program', () => {
  const { root, posted } = shownWith(program(['Provider', '> OpenAI'], RUNNING))
  const shown = must(root.querySelector<HTMLElement>('[aria-label="Sign-in program"]'))
  const press = new page.KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true })
  act(() => void shown.dispatchEvent(press as unknown as Event))
  const keys = posted.flatMap((intent) => (intent.type === 'agent.signin.keys' ? intent.keys : []))
  expect(keys).toContainEqual({
    type: 'key',
    code: 'KeyX',
    text: 'x',
    mods: { shift: false, ctrl: false, alt: false, meta: false },
    optionMeta: false,
  })
})

test('a program that ended signed in is checked, with no keys left to press', () => {
  const ended: SignInRunState = {
    at: 'ended',
    terminal: 't-1',
    end: { code: 0, signal: null },
    agent: 'asked',
  }
  const { text, root } = shownWith(program(['Signed in.'], ended))
  expect(text()).toContain('Checking the sign-in')
  expect(root.querySelector('[aria-label="Down"]')).toBeNull()
})

test('a program that stopped short says so above the ways, its lines under Details', () => {
  const ended: SignInRunState = {
    at: 'ended',
    terminal: 't-1',
    end: { code: 1, signal: null },
    agent: 'none',
  }
  const { text, root } = shownWith(program(['error: no browser', '', ''], ended))
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('stopped before it finished')
  expect(text()).toContain('Details')
  expect(text()).not.toContain('error: no browser')
  expect(text()).toContain('In a terminal')
})

test('a program tried again after it stopped short is not cancelled by the one before', () => {
  const ended: SignInRunState = {
    at: 'ended',
    terminal: 't-1',
    end: { code: 1, signal: null },
    agent: 'none',
  }
  const { root, button, posted, draw } = shownWith(program(['error: no browser'], ended))
  act(() => button('Sign in with In a terminal')?.click())
  // The core puts the old run away and shows the new one in one step.
  draw({ ...signedOut, terminal: program([], { at: 'opening' }) })
  expect(root.querySelector('[role="alert"]')).toBeNull()
  expect(posted.filter((intent) => intent.type === 'agent.signin.cancel')).toEqual([])
})

test('a program the daemon could not start says why above the ways', () => {
  const failed: SignInRunState = { at: 'failed', why: 'it has not said how it signs in yet' }
  const { root } = shownWith(program([], failed))
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('could not start')
})

test('a device code stays on the screen while the agent waits for the browser', () => {
  const { root, text } = picker({
    ...signedOut,
    busy: { [CLI]: 'signin' },
    waiting: {
      id: CLI,
      url: 'https://auth.openai.com/codex/device',
      message: 'Sign in to ChatGPT and enter this code: FWS7-DY2T0',
    },
  })
  expect(text()).toContain('Enter this code on auth.openai.com.')
  expect(root.querySelector('.lx-command')?.textContent).toContain('FWS7-DY2T0')
  expect(root.querySelector('[aria-label="Copy the code"]')).not.toBeNull()
})

test('Add is the rail’s last tab and offers the registry there', () => {
  const { root, text, posted } = picker({
    ...EMPTY_STATE.agents,
    signedIn: { [CLI]: 'authenticated' },
  })
  const tabs = [...root.querySelectorAll('[role="tab"]')]
  expect(tabs.at(-1)?.textContent).toBe('Add Agent')
  act(() => (tabs.at(-1) as HTMLElement | undefined)?.click())
  expect(posted).toContainEqual({ type: 'agents.catalog' })
  expect(text()).toContain('Add from the ACP Registry')
})
