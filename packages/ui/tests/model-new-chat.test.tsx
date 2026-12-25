/**
 * Another agent's model in a chat that keeps its own, as a person picks it: the agent's tab lists
 * its models under one quiet line, and a click starts a new chat with that model, no button and
 * no question between; a search marks such a row with what it does.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessView, Intent, OptionView } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsProvider } from '../src/agents-context.tsx'
import { ModelChip } from '../src/composer/model/model-chip.tsx'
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

const SESSION = must(sessionId('6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'))

const agent = (raw: string, name: string): HarnessView => ({
  id: must(harnessId(raw)),
  name,
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
})

const CLAUDE = agent('claude-acp', 'Claude Agent')
const CODEX = agent('codex-acp', 'Codex')

const select = (value: string, groups: Record<string, string[]>): OptionView => ({
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value,
  choices: {
    groups: Object.entries(groups).map(([id, values]) => ({
      id,
      name: null,
      values: values.map((each) => ({
        value: each,
        name: each,
        description: null,
        provider: null,
      })),
    })),
  },
})

/** A Claude chat past its first turn: its select offers Claude alone. */
const CHAT = select('claude-acp/opus', { 'claude-acp': ['claude-acp/opus'] })
/** The new chat's select: every agent's models. */
const DRAFT = select('claude-acp/opus', {
  'claude-acp': ['claude-acp/opus'],
  'codex-acp': ['codex-acp/high', 'codex-acp/low'],
})

function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

function picker(options: readonly OptionView[] = []) {
  const posted: Intent[] = []
  const root = document.createElement('div')
  document.body.append(root)
  const harnesses = [CLAUDE, CODEX]
  const face = must(toolbarPlan([CHAT], { harnesses, own: null }).model)
  act(() =>
    createRoot(root).render(
      <HostProvider value={recording(posted)}>
        <SlotsProvider value={{}}>
          <AgentsProvider
            agents={EMPTY_STATE.agents}
            harnesses={harnesses}
            draftModel={DRAFT}
            favourites={[]}
          >
            <ModelPanel
              session={SESSION}
              face={face}
              options={options}
              favourites={[]}
              close={() => undefined}
            />
          </AgentsProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  const tab = (name: string) =>
    [...root.querySelectorAll('[role="tab"]')].find((each) => each.textContent?.includes(name))
  const row = (value: string) =>
    [...root.querySelectorAll('[role="option"]')].find((each) => each.textContent?.includes(value))
  return { posted, root, tab, row }
}

test('another agent’s tab lists its models under one line, and a click starts a new chat', () => {
  const { posted, root, tab, row } = picker()
  act(() => (tab('Codex') as HTMLElement | undefined)?.click())
  expect(root.textContent).toContain('A model of Codex starts a new chat')
  expect(root.textContent).not.toContain('New Chat with Codex')
  act(() => (row('low') as HTMLElement | undefined)?.click())
  expect(posted).toEqual([
    {
      type: 'session.new',
      harness: CODEX.id,
      cwd: null,
      prompt: null,
      model: { from: SESSION, option: 'model', value: 'codex-acp/low' },
    },
  ])
})

test('the chat’s own agent picks as before, and says nothing of a new chat', () => {
  const { posted, root, tab, row } = picker()
  act(() => (tab('Claude Agent') as HTMLElement | undefined)?.click())
  expect(root.textContent).not.toContain('starts a new chat')
  act(() => (row('opus') as HTMLElement | undefined)?.click())
  expect(posted).toEqual([])
})

/** Tab as the browser hears it: whether it is left to it, to step on. */
const tabbed = (node: Element, shiftKey = false) => {
  const how = { key: 'Tab', shiftKey, bubbles: true, cancelable: true }
  const event = new page.KeyboardEvent('keydown', how)
  act(() => void node.dispatchEvent(event as never))
  return !event.defaultPrevented
}

test('Tab goes from the agents to the options and back, and a page left is back on the list', () => {
  const mode: OptionView = {
    ...select('ask', { modes: ['ask', 'plan'] }),
    id: 'mode',
    name: 'Mode',
    category: 'mode',
  }
  const { root } = picker([mode])
  const search = must(root.querySelector('input'))
  const chip = () => must(root.querySelector<HTMLElement>('.lx-option-chip'))
  const onRail = () => root.querySelector('.lx-model-side [data-focused]') !== null
  act(() => search.focus())
  expect(tabbed(search)).toBe(false)
  expect(onRail()).toBe(true)
  expect(tabbed(search)).toBe(true)
  act(() => chip().focus())
  expect(onRail()).toBe(false)
  // Shift-Tab, back in the field: the agents again.
  act(() => search.focus())
  expect(onRail()).toBe(true)
  expect(tabbed(search, true)).toBe(false)
  expect(onRail()).toBe(false)
  tabbed(search)
  act(() => chip().focus())
  act(() => chip().click())
  const list = must(root.querySelector('.lx-option-page'))
  act(
    () =>
      void list.dispatchEvent(
        new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never,
      ),
  )
  act(() => root.querySelector('input')?.focus())
  expect(onRail()).toBe(false)
})

test('with no option drawn the keys stay the picker’s: Tab goes round the list and the agents', () => {
  const { root } = picker()
  const search = must(root.querySelector('input'))
  const onRail = () => root.querySelector('.lx-model-side [data-focused]') !== null
  act(() => search.focus())
  for (const back of [false, true]) {
    expect(tabbed(search, back)).toBe(false)
    expect(onRail()).toBe(true)
    expect(tabbed(search, back)).toBe(false)
    expect(onRail()).toBe(false)
  }
})

test('each opening of the picker asks the machine once to check its agents again', () => {
  const posted: Intent[] = []
  const root = document.createElement('div')
  document.body.append(root)
  const harnesses = [CLAUDE, CODEX]
  const face = must(toolbarPlan([CHAT], { harnesses, own: null }).model)
  const mounted = createRoot(root)
  const draw = (open: boolean) =>
    act(() =>
      mounted.render(
        <HostProvider value={recording(posted)}>
          <AgentsProvider
            agents={EMPTY_STATE.agents}
            harnesses={harnesses}
            draftModel={DRAFT}
            favourites={[]}
          >
            <ModelChip
              session={SESSION}
              face={face}
              favourites={[]}
              recents={[]}
              open={open}
              setOpen={() => undefined}
              restore={() => undefined}
            />
          </AgentsProvider>
        </HostProvider>,
      ),
    )
  draw(false)
  expect(posted.filter((intent) => intent.type === 'agents.refresh')).toHaveLength(0)
  draw(true)
  expect(posted.filter((intent) => intent.type === 'agents.refresh')).toHaveLength(1)
})
