/**
 * A phone's start, from the first question to the chat: nothing is made before an agent is chosen;
 * a server that runs is never called ready, only the agent signed in is; the app closed in the middle
 * comes back to the same step; and Not Now, Back and a stop each lead somewhere.
 */
import type {
  AgentsView,
  HarnessView,
  Intent,
  PhoneServer,
  PhoneServers,
} from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act, useState } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { FIRST_AGENT_FLAG } from '../src/first-run/agent-need.ts'
import type { HandTouch } from '../src/lib/feel.ts'
import { setTouchPlayer } from '../src/lib/feel.ts'
import { createPageStore } from '../src/page/store.ts'
import type { PhoneStartProps } from '../src/servers/phone-start.tsx'
import { PhoneStart } from '../src/servers/phone-start.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  SVGElement: page.SVGElement,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const id = (raw: string) => harnessId(raw) as NonNullable<ReturnType<typeof harnessId>>
const CLI = id('localix-cli')
const CLAUDE = id('claude-acp')
const offer = (raw: typeof CLI, name: string, added: boolean) => ({
  id: raw,
  name,
  version: '1',
  description: `About ${name}`,
  icon: null,
  install: null,
  unavailable: null,
  added,
})
const OFFERED = [offer(CLI, 'Localix CLI', true), offer(CLAUDE, 'Claude Code', false)]
const HARNESS: HarnessView = {
  id: CLAUDE,
  name: 'Claude Code',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [{ id: 'account', name: 'Claude account', description: null, kind: 'agent' }],
}
const RUNS: PhoneServer = {
  id: 'a',
  name: 'This phone',
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: { ubuntu: null, node: null, localixd: null },
}
const COMES: PhoneServer = { ...RUNS, phase: 'installing', installed: false }

const idle = (): void => undefined

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  setTouchPlayer(() => undefined)
  document.body.innerHTML = ''
})

/** The start as the app holds it: the server and the choice given back to it as they change. */
async function begin(first: Partial<PhoneStartProps> = {}) {
  const did: string[] = []
  const posted: Intent[] = []
  const felt: HandTouch[] = []
  setTouchPlayer((touch) => void felt.push(touch))
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const servers = {
    create: async () => {
      did.push('create')
      return COMES
    },
    start: async (which: string) => void did.push(`start ${which}`),
    size: async () => 0,
  } as unknown as PhoneServers
  let turn: (next: Partial<PhoneStartProps>) => void = idle
  function App() {
    const [held, hold] = useState<Partial<PhoneStartProps>>(first)
    turn = (next) => hold((now) => ({ ...now, ...next }))
    return (
      <PhoneStart
        servers={servers}
        server={null}
        store={null}
        offered={OFFERED}
        wanted={null}
        choice={({ agent }) => {
          did.push(`choose ${agent ?? 'none'}`)
          turn({ wanted: agent })
        }}
        computer={<p>the ways</p>}
        done={() => did.push('done')}
        {...held}
      />
    )
  }
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    root = createRoot(node)
    root.render(<App />)
  })
  const button = (words: string) =>
    [...node.querySelectorAll<HTMLElement>('button, [role="radio"]')].find((each) =>
      `${each.getAttribute('aria-label') ?? ''} ${each.textContent ?? ''}`.includes(words),
    )
  return {
    node,
    did,
    posted,
    felt,
    store,
    button,
    title: () => node.querySelector('h1')?.textContent,
    press: (words: string) => act(async () => button(words)?.click()),
    set: (next: Partial<PhoneStartProps>) => act(async () => turn(next)),
    /** The server says how its agents stand. */
    tell: (agents: Partial<AgentsView>, harnesses: readonly HarnessView[] = []) =>
      act(async () =>
        store.receive({
          type: 'ops',
          ops: [
            {
              op: 'connection',
              connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses },
            },
            { op: 'agents', agents: { ...EMPTY_STATE.agents, ...agents } },
          ],
        }),
      ),
  }
}

test('nothing is made before the act, and then one wait brings the phone and the agent', async () => {
  const at = await begin()
  expect(at.title()).toBe('Choose Your Agent')
  await at.press('Claude Code')
  expect(at.did).toEqual([])
  await at.press('Continue with Claude Code')
  expect(at.did).toEqual(['create', `choose ${CLAUDE}`])
  await at.set({ server: COMES })
  expect(at.title()).toBe('Setting Up Claude Code')
  expect(at.felt).toEqual(['choice', 'press'])
})

test('a server that runs is not "ready": the agent comes, signs in, and only then it is said', async () => {
  const at = await begin({ server: COMES, wanted: CLAUDE })
  await at.set({ server: RUNS, store: at.store })
  expect(at.node.textContent).not.toContain('Ready')
  await at.tell({})
  expect(at.posted.filter((intent) => intent.type === 'agent.add')).toHaveLength(1)
  await at.tell({ signedIn: { [CLAUDE]: 'unauthenticated' } }, [HARNESS])
  expect(at.title()).toBe('Sign In to Claude Code')
  expect(at.node.textContent).not.toContain('Ready')
  await at.tell({ signedIn: { [CLAUDE]: 'authenticated' } }, [HARNESS])
  expect(at.title()).toBe('Claude Code Is Ready')
  // Felt once, at the end of it all; the parts before are lighter ticks.
  expect(at.felt.filter((touch) => touch === 'success')).toHaveLength(1)
  const pause = at.node.querySelector('.lx-begin-pause')
  await act(
    async () =>
      void pause?.dispatchEvent(new page.Event('animationend', { bubbles: true }) as never),
  )
  expect(at.posted.at(-1)).toEqual({ type: 'draft.agent', id: CLAUDE })
  expect(at.did.at(-1)).toBe('done')
})

test('Back from the wait asks again and the phone goes on; the choice then only changes the agent', async () => {
  const at = await begin({ server: COMES, wanted: CLAUDE })
  await at.press('Back')
  expect(at.title()).toBe('Choose Your Agent')
  await at.press('Continue with Localix CLI')
  expect(at.did).toEqual(['choose none', `choose ${CLI}`])
  // The phone brings this one with it: there is no part of its own to wait for.
  expect([...at.node.querySelectorAll('.lx-begin-part')].map((each) => each.textContent)).toEqual([
    'Linux',
    'Localix',
  ])
})

test('Not Now at the sign-in opens the chat, and its window does not ask the same again', async () => {
  const at = await begin({ server: RUNS, wanted: CLAUDE })
  await at.set({ store: at.store })
  await at.tell({ signedIn: { [CLAUDE]: 'unauthenticated' } }, [HARNESS])
  await at.press('Not Now')
  expect(at.posted).toContainEqual({ type: 'flag', name: FIRST_AGENT_FLAG, on: true })
  expect(at.did.at(-1)).toBe('done')
})

test('the app opened again goes on by itself; stopped by the person it waits, and is no failure', async () => {
  const rests = { ...RUNS, phase: 'stopped' } as const
  const at = await begin({ server: rests, wanted: CLAUDE })
  expect(at.did).toEqual(['start a'])
  await at.set({ server: COMES })
  expect(at.title()).toBe('Setting Up Claude Code')
  await at.set({ server: rests })
  expect(at.did).toEqual(['start a'])
  expect(at.title()).toBe('Setup Paused')
  expect(at.felt).not.toContain('error')
  await at.press('Continue')
  expect(at.did).toEqual(['start a', 'start a'])
})

test('a stop says why and is felt, with Try Again and a way out', async () => {
  const stopped = {
    ...COMES,
    phase: 'failed',
    why: 'There is no room left on this phone.',
  } as const
  const at = await begin({ server: stopped, wanted: CLAUDE })
  expect(at.node.textContent).toContain('There is no room left on this phone.')
  expect(at.felt).toEqual(['error'])
  await at.press('Try Again')
  expect(at.did).toEqual(['start a'])
  expect(at.button('Remove and Start Over')).toBeDefined()
})

test('a computer of the person’s is a page of its own, one Back from the choice', async () => {
  const at = await begin()
  await at.press('Use a Computer Instead')
  expect(at.node.textContent).toContain('the ways')
  await at.press('Back')
  expect(at.title()).toBe('Choose Your Agent')
})
