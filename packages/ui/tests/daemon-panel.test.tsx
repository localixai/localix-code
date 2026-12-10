/**
 * The localixd panel as a person moves through it: a row that opens another panel (the agents,
 * the plans' usage) is one step deeper, so Back and Escape there come back to localixd, never to
 * the chat; and the commit message rules are typed on the panel's own page, kept by localixd as
 * the field is left.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { HistoryProvider } from '../src/home/history.tsx'
import { HostProvider } from '../src/host.tsx'
import type { AskedScreen, Signal, UiHost } from '../src/host.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    HTMLInputElement: page.HTMLInputElement,
    HTMLTextAreaElement: page.HTMLTextAreaElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
    // A panel's path measures its edges (`use-edges.ts`); the page has nothing to lay out.
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host that does nothing but keep what the page posts and hand it the signals sent. */
function fakeHost() {
  const posted: Intent[] = []
  const listeners = new Set<(signal: Signal) => void>()
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  const host = new Proxy(idle() as object, {
    get: (_target, key) => {
      if (key === 'post') return (intent: Intent) => posted.push(intent)
      if (key === 'listen')
        return (listener: (signal: Signal) => void) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        }
      return idle()
    },
  }) as UiHost
  const send = (signal: Signal) => {
    for (const listener of listeners) listener(signal)
  }
  return { host, posted, send }
}

async function drawn() {
  const fake = fakeHost()
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () =>
    root.render(
      <HostProvider value={fake.host}>
        <HistoryProvider state={EMPTY_STATE} route={{ kind: 'home' }}>
          <p>chat</p>
        </HistoryProvider>
      </HostProvider>,
    ),
  )
  await act(async () => fake.send({ type: 'show', screen: 'daemon' }))
  const done = async () => {
    await act(async () => root.unmount())
    element.remove()
  }
  return { ...fake, done }
}

const dialog = (name: string) =>
  page.document.querySelector(`[role="dialog"][aria-label="${name}"]`)

/** The row of the open panel whose name is `name`. */
function row(name: string): HTMLButtonElement {
  const rows = [...page.document.querySelectorAll('button.lx-setting')]
  const found = rows.find(
    (button) => button.querySelector('.lx-setting-name')?.textContent === name,
  )
  if (!found) throw new Error(`no row ${name}`)
  return found as unknown as HTMLButtonElement
}

/** The button at the head of the panel named `panel`: Back, or its Close. */
const head = (panel: string) =>
  dialog(panel)?.querySelector('.lx-header button') as unknown as HTMLButtonElement

for (const [name, panel] of [
  ['Plan Usage', 'Usage'],
  ['Agents', 'Agents'],
] as const) {
  test(`Back on ${panel}, opened from localixd, comes back to localixd`, async () => {
    const { done } = await drawn()
    await act(async () => row(name).click())
    expect(dialog(panel)).not.toBeNull()
    expect(head(panel).getAttribute('aria-label')).toBe('Back')
    await act(async () => head(panel).click())
    expect(dialog('localixd')).not.toBeNull()
    expect(dialog(panel)).toBeNull()
    await done()
  })

  test(`Escape on ${panel}, opened from localixd, comes back to localixd`, async () => {
    const { done } = await drawn()
    await act(async () => row(name).click())
    const box = dialog(panel) as unknown as HTMLElement
    await act(async () => {
      box.dispatchEvent(
        new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never,
      )
    })
    expect(dialog('localixd')).not.toBeNull()
    await done()
  })
}

test('the usage panel opened on its own still closes to the chat', async () => {
  const { send, done } = await drawn()
  await act(async () => send({ type: 'show', screen: 'usage' }))
  expect(head('Usage').getAttribute('aria-label')).toBe('Close usage')
  await act(async () => head('Usage').click())
  expect(dialog('Usage')).toBeNull()
  expect(dialog('localixd')).toBeNull()
  await done()
})

test('the commit message rules are typed on the panel itself, kept as the field is left', async () => {
  const { posted, done } = await drawn()
  const rows = [...page.document.querySelectorAll('.lx-setting-name')].map((n) => n.textContent)
  expect(rows).not.toContain('Commit Message Rules')
  const field = page.document.querySelector(
    'textarea[aria-label="Commit Message Rules"]',
  ) as unknown as HTMLTextAreaElement
  expect(field).not.toBeNull()
  await act(async () => {
    field.focus()
    field.value = 'Conventional Commits'
    field.dispatchEvent(new page.Event('input', { bubbles: true }) as never)
  })
  await act(async () => field.blur())
  expect(posted).toContainEqual({
    type: 'setting',
    field: 'commitInstructions',
    value: 'Conventional Commits',
  })
  await done()
})

/** The steps of the open panel's path, as they read: each step's words, the current one last. */
const path = (panel: string) =>
  [...(dialog(panel)?.querySelectorAll('.lx-header .lx-crumb') ?? [])].map((n) => n.textContent)

test('a panel opened from localixd names where it stands, and its first step goes back', async () => {
  const { done } = await drawn()
  expect(path('localixd')).toEqual(['localixd'])
  await act(async () => row('Agents').click())
  expect(path('Agents')).toEqual(['localixd', 'Agents'])
  const up = dialog('Agents')?.querySelector('.lx-header button.lx-crumb') as unknown as
    | HTMLButtonElement
    | undefined
  expect(up?.textContent).toBe('localixd')
  await act(async () => up?.click())
  expect(dialog('localixd')).not.toBeNull()
  await done()
})

test("a page of localixd's panel stands under localixd in the same path", async () => {
  const { done } = await drawn()
  await act(async () => row('Starred Models').click())
  expect(path('localixd')).toEqual(['localixd', 'Starred Models'])
  const current = dialog('localixd')?.querySelector('.lx-header [aria-current="page"]')
  expect(current?.textContent).toBe('Starred Models')
  await done()
})

test('a screen the host asks in the frame its route is told stays open over that route', async () => {
  // The host's `show` and its route reach the page together (a chat the window's bar opens or
  // brings forward): drawn in one pass, the route shuts what was open and the screen comes after.
  const fake = fakeHost()
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  const tree = (asked: AskedScreen | null) => (
    <HostProvider value={fake.host}>
      <HistoryProvider state={EMPTY_STATE} route={{ kind: 'home' }} asked={asked}>
        <p>chat</p>
      </HistoryProvider>
    </HostProvider>
  )
  await act(async () => root.render(tree(null)))
  await act(async () => root.render(tree({ screen: 'daemon', n: 1 })))
  expect(dialog('localixd')).not.toBeNull()
  // A route told after it, with nothing asked (the host showing a chat), shuts it.
  await act(async () => root.render(tree({ screen: 'daemon', n: 1 })))
  expect(dialog('localixd')).toBeNull()
  // Asked again, it opens again.
  await act(async () => root.render(tree({ screen: 'daemon', n: 2 })))
  expect(dialog('localixd')).not.toBeNull()
  await act(async () => root.unmount())
  element.remove()
})
