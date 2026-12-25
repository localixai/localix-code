/**
 * Choose an Agent, as a person goes through it where a new chat would be: one is chosen, and one
 * act takes it from not here to its own sign-in; once it is signed in the step is gone and the new
 * chat is with it; an install that failed says why; Not Now is kept; Back leads to the choice.
 */
import type { AgentsView, HarnessView, Intent, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AgentsProvider } from '../src/agents-context.tsx'
import { FIRST_AGENT_FLAG } from '../src/first-run/agent-need.ts'
import { useAgentStep } from '../src/first-run/agent-step.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  SVGElement: page.SVGElement,
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const id = (raw: string) => {
  const made = harnessId(raw)
  if (made === null) throw new Error(raw)
  return made
}
const CLI = id('localix-cli')
const CLAUDE = id('claude-acp')

const harness = (raw: typeof CLI, name: string): HarnessView => ({
  id: raw,
  name,
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [
    { id: 'account', name: `${name} account`, description: `Use ${name} account`, kind: 'agent' },
  ],
})
const listed = (raw: typeof CLI, name: string) => ({
  id: raw,
  name,
  version: '1.0.0',
  description: `About ${name}`,
  icon: null,
  install: 'npm package',
  unavailable: null,
  added: false,
})

const NEW: AgentsView = {
  ...EMPTY_STATE.agents,
  catalog: 'ready',
  available: [listed(CLI, 'Localix CLI'), listed(CLAUDE, 'Claude Code')],
  signedIn: { [CLI]: 'unauthenticated' },
}
const stateOf = (agents: AgentsView, harnesses: readonly HarnessView[]): ViewState => ({
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses },
  listing: 'complete',
  flags: {},
  agents,
})

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})

function Place({ state }: { readonly state: ViewState }) {
  const stand = useAgentStep(state)
  return stand.at === 'step' ? stand.step : <p>{stand.at === 'none' ? 'the chat' : 'a wait'}</p>
}

async function start(first: ViewState) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => void posted.push(intent) } as unknown as UiHost
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const show = (state: ViewState) =>
    act(async () =>
      root?.render(
        <HostProvider value={host}>
          <AgentsProvider
            agents={state.agents}
            harnesses={state.connection.harnesses}
            draftModel={null}
            favourites={[]}
          >
            <Place state={state} />
          </AgentsProvider>
        </HostProvider>,
      ),
    )
  await show(first)
  const away = () => act(async () => root?.render(null))
  const button = (label: string) =>
    [...node.querySelectorAll('button')].find(
      (each) => each.getAttribute('aria-label') === label || each.textContent === label,
    )
  const press = (label: string) => act(async () => button(label)?.click())
  const choose = (name: string) =>
    act(async () =>
      [...node.querySelectorAll<HTMLElement>('[role="radio"]')]
        .find((each) => each.textContent?.includes(name))
        ?.click(),
    )
  return { node, posted, show, away, button, press, choose }
}

const HERE = [harness(CLI, 'Localix CLI')]

test('the agent chosen is asked for once, comes with its progress, signs in, and has the chat', async () => {
  const at = await start(stateOf(NEW, HERE))
  expect(at.node.textContent).toContain('Choose Your Agent')
  await at.choose('Claude Code')
  // A touch on a row brings nothing: the act that names it does.
  expect(at.posted.some((intent) => intent.type === 'agent.add')).toBe(false)
  await at.press('Continue with Claude Code')
  await at.show(stateOf({ ...NEW, busy: { [CLAUDE]: 'add' } }, HERE))
  expect(at.posted.filter((intent) => intent.type === 'agent.add')).toEqual([
    { type: 'agent.add', id: CLAUDE, force: false },
  ])
  expect(at.node.textContent).toContain('Setting Up Claude Code')

  // Installed: its own ways in are there by themselves.
  const both = [...HERE, harness(CLAUDE, 'Claude Code')]
  const out = { ...NEW, signedIn: { ...NEW.signedIn, [CLAUDE]: 'unauthenticated' as const } }
  await at.show(stateOf(out, both))
  expect(at.button('Sign in with Claude Code account')).toBeDefined()
  // What a way says of itself is there only where it says more than its name.
  expect(at.node.textContent).not.toContain('Use Claude Code account')
  // Asked again how it stands, its page stays where the person is.
  await at.show(stateOf(NEW, both))
  expect(at.button('Sign in with Claude Code account')).toBeDefined()

  await at.show(stateOf({ ...NEW, signedIn: { [CLAUDE]: 'authenticated' } }, both))
  expect(at.node.textContent).toBe('the chat')
  expect(at.posted.at(-1)).toEqual({ type: 'draft.agent', id: CLAUDE })
})

const both = [...HERE, harness(CLAUDE, 'Claude Code')]
const OUT: AgentsView = {
  ...NEW,
  signedIn: { [CLI]: 'unauthenticated', [CLAUDE]: 'unauthenticated' },
}

test('an agent that is here and has not answered yet is still coming: the ring is not closed', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.choose('Claude Code')
  await at.press('Continue with Claude Code')
  await at.show(stateOf(NEW, both))
  expect(at.node.textContent).toContain('Setting Up Claude Code')
  expect(at.node.textContent).toContain('Starting…')
  const ring = at.node.querySelector('[role="progressbar"]')
  expect(Number(ring?.getAttribute('aria-valuenow'))).toBeLessThan(100)
})

test('the step drawn again stands with the agent chosen, not at the question', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.choose('Claude Code')
  await at.press('Continue with Claude Code')
  await at.show(stateOf({ ...NEW, busy: { [CLAUDE]: 'add' } }, HERE))
  // Another tab is opened over it while the agent comes in, and it is there as the person returns.
  await at.away()
  await at.show(stateOf(OUT, both))
  expect(at.button('Sign in with Claude Code account')).toBeDefined()
})

test('one that passed for ready and then says it is signed out is signed in to, not chosen anew', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.choose('Claude Code')
  await at.press('Continue with Claude Code')
  await at.show(stateOf({ ...NEW, cannotSay: [CLAUDE] }, both))
  expect(at.node.textContent).toBe('the chat')
  await at.show(stateOf(OUT, both))
  expect(at.button('Sign in with Claude Code account')).toBeDefined()
})

test('Back in a sign-in under way stops it and stays with the agent', async () => {
  const at = await start(stateOf(OUT, both))
  await at.choose('Claude Code')
  await at.press('Continue with Claude Code')
  await at.show(stateOf({ ...OUT, busy: { [CLAUDE]: 'signin' } }, both))
  // The screen's own Back is the way out: no second one beside it.
  expect(at.button('Cancel')).toBeUndefined()
  await at.press('Back')
  expect(at.posted.at(-1)).toEqual({ type: 'agent.signin.cancel', id: CLAUDE })
  await at.show(stateOf(OUT, both))
  expect(at.button('Sign in with Claude Code account')).toBeDefined()
})

test('an agent taken off the computer is asked about again, and never brought back by itself', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.choose('Claude Code')
  await at.press('Continue with Claude Code')
  await at.show(stateOf(OUT, both))
  const adds = () => at.posted.filter((intent) => intent.type === 'agent.add').length
  const before = adds()
  await at.show(stateOf(NEW, HERE))
  expect(at.node.textContent).toContain('Choose Your Agent')
  expect(adds()).toBe(before)
  await at.press('Continue with Claude Code')
  expect(adds()).toBe(before + 1)
})

test('one that is here asks for its account alone, and Back returns to the others', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.press('Continue with Localix CLI')
  expect(at.button('Sign in with Localix CLI account')).toBeDefined()
  await at.press('Back')
  expect(at.node.textContent).toContain('Choose Your Agent')
})

test('an install that failed says why, and Try Again asks for it anew', async () => {
  const at = await start(stateOf({ ...NEW, busy: { [CLAUDE]: 'add' } }, HERE))
  // One asked for from another device is followed from where it is.
  expect(at.node.textContent).toContain('Setting Up Claude Code')
  const failed = { id: CLAUDE, action: 'add', message: 'No space left on device' } as const
  await at.show(stateOf({ ...NEW, failed }, HERE))
  expect(at.node.textContent).toContain('No space left on device')
  await at.press('Try Again')
  expect(at.posted.at(-1)).toEqual({ type: 'agent.add', id: CLAUDE, force: false })
})

test('with no network the agents here stay, and the rest is read again as it comes back', async () => {
  const offline = { ...NEW, catalog: 'failed' as const, available: [] }
  const at = await start(stateOf(offline, HERE))
  expect(at.button('Continue with Localix CLI')).toBeDefined()
  const asked = () => at.posted.filter((intent) => intent.type === 'agents.catalog').length
  const before = asked()
  await at.press('Look for More Agents')
  await act(async () => void page.dispatchEvent(new page.Event('online')))
  expect(asked()).toBe(before + 2)
})

test('Not Now is kept by the computer, and no agent is forced on the new chat', async () => {
  const at = await start(stateOf(NEW, HERE))
  await at.press('Not Now')
  expect(at.posted.at(-1)).toEqual({ type: 'flag', name: FIRST_AGENT_FLAG, on: true })
  await at.show({ ...stateOf(NEW, HERE), flags: { [FIRST_AGENT_FLAG]: true } })
  expect(at.node.textContent).toBe('the chat')
  expect(at.posted.some((intent) => intent.type === 'draft.agent')).toBe(false)
})
