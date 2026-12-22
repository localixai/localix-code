/**
 * An agent's row in the agents panel never stands with nothing a person can do: a sign-in the
 * agent refused is said under the row; an agent whose ways are not known yet offers to ask again,
 * and one that cannot say how it stands says so; its own sign-in answered with no word after says that, with the way's own hint;
 * and one not installed names the program to install, with the line that installs it.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { AgentsView, HarnessView, Intent, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsPanel } from '../src/home/agents-panel.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { toastNow } from '../src/toast/store.ts'
import { openPage } from './support/page.ts'
import { press } from './support/press.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
const realMatch = globalThis.matchMedia
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  globalThis.matchMedia = realMatch
})

const AGY =
  harnessId('antigravity') ??
  (() => {
    throw new Error('antigravity')
  })()

const ways = (count: number): HarnessView['signIn'] =>
  [
    { id: 'oauth-personal', name: 'Log in with Google', description: null, kind: 'agent' },
    {
      id: 'opencode-login',
      name: 'Log in from the terminal',
      description: 'Run `agy login` in the terminal',
      kind: 'agent',
    },
  ].slice(0, count) as HarnessView['signIn']

const agent = (change: Partial<HarnessView>): HarnessView => ({
  id: AGY,
  name: 'Google Antigravity',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: ways(2),
  ...change,
})

function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

/** The main pointer: a finger, or a mouse. */
function pointer(coarse: boolean): void {
  globalThis.matchMedia = ((query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof matchMedia
}

async function drawn(harness: HarnessView, agents: Partial<AgentsView> = {}) {
  const posted: Intent[] = []
  const state: ViewState = {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses: [harness] },
    agents: { ...EMPTY_STATE.agents, catalog: 'ready', ...agents },
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => {
    root?.render(
      <HostProvider value={recording(posted)}>
        <AgentsPanel state={state} />
      </HostProvider>,
    )
  })
  return { node, posted }
}

/** Presses the button whose words are `words`. */
function pressWords(node: Element, words: string): void {
  const button = Array.from(node.querySelectorAll('button')).find(
    (each) => each.textContent?.trim() === words,
  )
  if (!button) throw new Error(`no button ${words}`)
  button.click()
}

const row = (node: Element) => node.querySelector('.lx-agents-row')?.textContent ?? ''

test('a sign-in the agent refused is said under its row, not only as a toast', async () => {
  pointer(false)
  const message = 'GEMINI_API_KEY is not set'
  const { node } = await drawn(agent({}), { failed: { id: AGY, action: 'signin', message } })
  expect(node.querySelector('.lx-agents-row [role="alert"]')?.textContent).toContain(
    'GEMINI_API_KEY',
  )
  expect(row(node)).toContain('Not signed in')
  expect(toastNow()?.text).not.toBe(message)
})

test('ways not known yet: the row says so and asks again on a press', async () => {
  pointer(false)
  const { node, posted } = await drawn(agent({ signIn: [] }), {
    cannotSay: [AGY],
    signedIn: { [AGY]: 'unknown' },
  })
  expect(row(node)).toContain('Sign-in not known')
  await act(async () => press(node, 'Check Google Antigravity again'))
  expect(posted).toContainEqual({ type: 'agent.check', id: AGY })
})

test('an agent that cannot say how it stands says so beside its Sign In', async () => {
  pointer(false)
  const { node } = await drawn(agent({}), {
    cannotSay: [AGY],
    signedIn: { [AGY]: 'unknown' },
  })
  expect(row(node)).toContain('Sign-in not known')
  expect(node.querySelector('[aria-label="Sign in to Google Antigravity"]')).not.toBeNull()
})

test('its own sign-in answered with no word after says so, with the way’s hint', async () => {
  pointer(false)
  const ended = { id: AGY, method: 'opencode-login', agent: 'silent' as const }
  const { node, posted } = await drawn(agent({}), { signInEnded: ended })
  expect(row(node)).toContain('can’t say who is signed in')
  expect(row(node)).toContain('Run `agy login` in the terminal')
  await act(async () => pressWords(node, 'Try Again'))
  expect(posted).toContainEqual({ type: 'agent.signin', id: AGY, method: 'opencode-login' })
  await act(async () => pressWords(node, 'Done'))
  expect(posted).toContainEqual({ type: 'agent.signin.cancel', id: AGY })
})

test('while the agent is asked after its own sign-in, only Cancel stands, with no hint yet', async () => {
  pointer(false)
  const ended = { id: AGY, method: 'opencode-login', agent: 'asked' as const }
  const { node, posted } = await drawn(agent({}), { signInEnded: ended })
  const place = node.querySelector('.lx-agents-ask')
  expect(place?.textContent).toBe('Checking the sign-in…Cancel')
  expect(place?.querySelector('[role="status"]')).toBeNull()
  await act(async () => pressWords(node, 'Cancel'))
  expect(posted).toContainEqual({ type: 'agent.signin.cancel', id: AGY })
})

test('an agent not installed says so on the computer, with the line that installs it', async () => {
  pointer(false)
  const missing = agent({
    state: 'missing',
    signIn: [],
    command: 'agy',
    install: 'brew install agy',
  })
  const { node } = await drawn(missing)
  expect(row(node)).toContain('Not installed')
  expect(row(node)).toContain(
    'Google Antigravity needs agy, which is not installed on this computer.',
  )
  expect(row(node)).toContain('brew install agy')
})
