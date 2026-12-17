/**
 * The usage ring's press opens Settings over the screen on Plan Usage (its hover keeps the card),
 * and the chat history holds the chats alone: plan usage is Settings'. A chat the host shows (its
 * New Chat, a session a command opened) takes the place of a panel over the screen. Where the host
 * has its own places (the web's workspace), nothing is drawn over the screen: the chats go to its
 * side and the usage to its Settings tab.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Route, UsageView } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { UsageRing } from '../src/composer/usage-ring.tsx'
import { HistoryProvider, useHistoryToggle } from '../src/home/history.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { AppPage, HostPlaces } from '../src/slots.tsx'
import { SlotsProvider } from '../src/slots.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    // What the panels' motion reads of a page.
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  // A panel leaves at once: the page under test animates nothing.
  MotionGlobalConfig.skipAnimations = true
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host every member of which is a function doing nothing, however deep it is reached. */
const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })

const usage: UsageView = {
  contextUsed: 69_000,
  contextSize: 100_000,
  cost: null,
  lastTurn: null,
  seen: null,
}

function ChatsButton() {
  const toggle = useHistoryToggle()
  return (
    <button type="button" className="chats" onClick={toggle}>
      Chats
    </button>
  )
}

const tree = (route: Route) => (
  <HostProvider value={idle() as UiHost}>
    <HistoryProvider state={EMPTY_STATE} route={route}>
      <ChatsButton />
      <UsageRing usage={usage} />
    </HistoryProvider>
  </HostProvider>
)

async function drawn() {
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () => root.render(tree({ kind: 'home' })))
  return { element, root }
}

/** Presses the button `selector` names inside `element`, as a person's click would. */
const press = (element: { querySelector: (selector: string) => unknown }, selector: string) =>
  (element.querySelector(selector) as HTMLButtonElement | null)?.click()

const dialog = (name: string) =>
  page.document.querySelector(`[role="dialog"][aria-label="${name}"]`)

test('a press on the ring opens Settings on Plan Usage', async () => {
  const { element, root } = await drawn()
  await act(async () => press(element, '.lx-usage-button'))
  const settings = dialog('Settings')
  expect(settings?.querySelector('.lx-prefs-title')?.textContent).toBe('Plan Usage')
  expect(dialog('Session history')).toBeNull()
  await act(async () => root.unmount())
  element.remove()
})

test('the chat history no longer shows plan usage', async () => {
  const { element, root } = await drawn()
  await act(async () => press(element, '.chats'))
  const history = dialog('Session history')
  expect(history).not.toBeNull()
  expect(history?.textContent ?? '').not.toContain('Plan usage')
  await act(async () => root.unmount())
  element.remove()
})

test('a chat the host shows, a new one too, closes the panel over the screen', async () => {
  const { element, root } = await drawn()
  await act(async () => press(element, '.chats'))
  expect(dialog('Session history')).not.toBeNull()
  await act(async () => root.render(tree({ kind: 'home' })))
  expect(dialog('Session history')).toBeNull()
  await act(async () => root.unmount())
  element.remove()
})

test('where the host has its own places, the chats and the usage go there, nothing over the screen', async () => {
  const went: (AppPage | 'chats')[] = []
  const places: HostPlaces = { chats: () => went.push('chats'), page: (shown) => went.push(shown) }
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () =>
    root.render(<SlotsProvider value={{ places }}>{tree({ kind: 'home' })}</SlotsProvider>),
  )
  await act(async () => press(element, '.chats'))
  await act(async () => press(element, '.lx-usage-button'))
  // The host is told the page itself, once: Settings is asked for it by the host's place alone.
  expect(went).toEqual(['chats', 'usage'])
  expect(dialog('Session history')).toBeNull()
  expect(dialog('Settings')).toBeNull()
  await act(async () => root.unmount())
  element.remove()
})
