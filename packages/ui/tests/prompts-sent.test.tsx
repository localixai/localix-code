/**
 * The prompts a person sends without a chat's composer sending them: one the agent suggested,
 * Compact in the usage card, and a new chat's first, which starts the chat with it and, where the
 * chat did not start, keeps its words and goes again as a prompt of its own.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type {
  HarnessView,
  Intent,
  PromptKey,
  SessionId,
  SessionView,
  ViewState,
} from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { Toolbar } from '../src/composer/toolbar.tsx'
import { PromptSuggestions } from '../src/dock/prompt-suggestions.tsx'
import { DraftScreen } from '../src/home/draft-screen.tsx'
import { HistoryProvider } from '../src/home/history.tsx'
import type { Draft, Signal, UiHost } from '../src/host.tsx'
import { EMPTY_DRAFT, HostProvider } from '../src/host.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const S1 = 's1' as SessionId
const nothing = () => undefined

/** `what` drawn over a host that keeps drafts and records what is posted. */
async function draw(what: ReactNode) {
  const posted: Intent[] = []
  const drafts = new Map<string, Draft>()
  const heard = new Set<(signal: Signal) => void>()
  const host = new Proxy(
    {
      post: (intent: Intent) => void posted.push(intent),
      readDraft: (key: string) => drafts.get(key) ?? EMPTY_DRAFT,
      writeDraft: (key: string, draft: Draft) => void drafts.set(key, draft),
      listen: (listener: (signal: Signal) => void) => {
        heard.add(listener)
        return () => heard.delete(listener)
      },
    } as unknown as UiHost,
    { get: (own, key) => own[key as keyof UiHost] ?? nothing },
  )
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<HostProvider value={host}>{what}</HostProvider>))
  const signal = (said: Signal) =>
    act(async () => {
      for (const listener of heard) listener(said)
    })
  const prompts = (): Intent[] => posted.filter((intent) => 'key' in intent || 'prompt' in intent)
  return { node, prompts, drafts, signal }
}

const button = (words: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === words)

test('a suggestion pressed is sent as the person’s prompt', async () => {
  const { prompts } = await draw(<PromptSuggestions session={S1} suggestions={['Run the tests']} />)
  await act(async () => button('Run the tests')?.click())
  expect(prompts()).toEqual([
    {
      type: 'prompt',
      session: S1,
      key: expect.any(String),
      parts: [{ kind: 'text', text: 'Run the tests' }],
    },
  ])
})

test('Compact is a prompt too, where the agent has the command and there is a chat', async () => {
  const session = {
    id: S1,
    items: [{}],
    commands: [{ name: 'compact' }],
    options: [],
    harness: null,
    usage: { contextUsed: 50, contextSize: 100, cost: null, lastTurn: null, seen: null },
  } as unknown as SessionView
  const { node, prompts } = await draw(
    <Toolbar
      session={session}
      harnesses={[]}
      settings={EMPTY_STATE.settings}
      stop={false}
      ready={false}
      queues={false}
      sent={0}
      press={nothing}
      mention={nothing}
      command={nothing}
      modelOpen={false}
      setModelOpen={nothing}
      restore={nothing}
    />,
  )
  await act(async () => node.querySelector<HTMLElement>('.lx-usage-button')?.click())
  await act(async () => document.querySelector<HTMLElement>('.lx-usage-compact')?.click())
  expect(prompts()).toEqual([
    {
      type: 'prompt',
      session: S1,
      key: expect.any(String),
      parts: [{ kind: 'text', text: '/compact' }],
    },
  ])
})

const AGENT = {
  id: 'one',
  name: 'One',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
} as unknown as HarnessView

const NEW_CHAT: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses: [AGENT] },
  workspace: { ...EMPTY_STATE.workspace, folders: [{ name: 'shop', path: '/work/shop' }] },
  // An agent that takes a message: with none, the new chat asks for one first.
  agents: { ...EMPTY_STATE.agents, signedIn: { [AGENT.id]: 'authenticated' } },
}

/** The key a new chat was started with. */
function keyOf(intent: Intent | undefined): PromptKey {
  if (intent?.type !== 'session.new' || !intent.prompt) throw new Error('no chat started')
  return intent.prompt.key
}

test('a new chat’s first prompt starts it; one that failed keeps its words and goes again', async () => {
  const { node, prompts, drafts, signal } = await draw(
    <HistoryProvider state={NEW_CHAT} route={{ kind: 'home' }}>
      <DraftScreen state={NEW_CHAT} />
    </HistoryProvider>,
  )
  const field = node.querySelector('textarea')
  if (field === null) throw new Error('no composer')
  await act(async () => typeInto(field, 'Fix the cart'))
  await act(async () => {
    const enter = new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    field.dispatchEvent(enter as unknown as Event)
  })
  const parts = [{ kind: 'text', text: 'Fix the cart' }]
  const start = (key: unknown) =>
    ({
      type: 'session.new',
      harness: null,
      cwd: '/work/shop',
      prompt: { key, parts },
      model: null,
    }) as Intent
  expect(prompts()).toEqual([start(expect.any(String))])
  const key = keyOf(prompts()[0])
  await signal({ type: 'launch', key, error: 'It did not start.', session: null, signIn: false })
  expect(node.textContent).toContain('It did not start.')
  // The new chat's words are its own draft's, still there.
  expect(drafts.get('draft')?.text).toBe('Fix the cart')
  await act(async () => button('Retry')?.click())
  const again = keyOf(prompts()[1])
  expect(prompts()).toEqual([start(key), start(again)])
  expect(again).not.toBe(key)
  await signal({ type: 'launch', key: again, error: null, session: S1, signIn: false })
  expect(drafts.get('draft')).toEqual(EMPTY_DRAFT)
})
