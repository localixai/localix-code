/**
 * The panel over the screen where a host has no tabs (VS Code): every screen it asks for opens the
 * one Settings on its section, never a panel of its own: localixd the machine in use's page, the
 * usage Plan Usage, the agents Agents. A page inside stands under Settings in the panel's path and
 * Back comes back up; Close goes to the chat; the commit message rules are typed in General, kept
 * by localixd as the field is left.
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

/** The steps of the open panel's path, as they read: each step's words, the current one last. */
const path = (panel: string) =>
  [...(dialog(panel)?.querySelectorAll('.lx-header .lx-crumb') ?? [])].map((n) => n.textContent)

/** The title of the section the Settings panel shows. */
const section = () => dialog('Settings')?.querySelector('.lx-prefs-title')?.textContent

async function shown(screen: 'daemon' | 'usage' | 'agents') {
  const drawnNow = await drawn()
  await act(async () => drawnNow.send({ type: 'show', screen }))
  return drawnNow
}

test('wide, localixd opens Settings on the machine in use, under Settings in the path; Back lists them', async () => {
  const { done } = await shown('daemon')
  const [first, machine] = path('Settings')
  expect([first, path('Settings').length]).toEqual(['Settings', 2])
  // The page of one computer is headed by that computer; the list beside it keeps its own.
  expect(section()).toBe(machine)
  // The computer's own pages wait under its Advanced.
  const advanced = dialog('Settings')?.querySelector('.lx-fold-line') as HTMLElement | null
  expect(advanced?.textContent).toBe('Advanced')
  await act(async () => advanced?.click())
  expect(row('About This Computer')).not.toBeNull()
  await act(async () => head('Settings').click())
  expect(path('Settings')).toEqual(['Settings'])
  expect(dialog('Settings')?.textContent).toContain(machine ?? '')
  await done()
})

test('narrow, the whole way is in the head with one Back, and the section draws none of its own', async () => {
  // A panel as narrow as a sidebar's: the section stands over the list (its container query).
  const width = Object.getOwnPropertyDescriptor(page.HTMLElement.prototype, 'clientWidth')
  Object.defineProperty(page.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 360,
  })
  try {
    const { done } = await shown('daemon')
    expect(path('Settings')).toHaveLength(3)
    expect(path('Settings').slice(0, 2)).toEqual(['Settings', 'Computers'])
    expect(dialog('Settings')?.querySelectorAll('.lx-settings-back')).toHaveLength(0)
    // The page of one computer is headed by that computer, never the list's title and line.
    const lead = () => dialog('Settings')?.querySelector('.lx-prefs-lead')
    expect(section()).toBe(path('Settings')[2])
    expect(lead()).toBeNull()
    // Back: the machine's page off, then the section off the list, each one step.
    await act(async () => head('Settings').click())
    expect(path('Settings')).toEqual(['Settings', 'Computers'])
    expect(section()).toBe('Computers')
    expect(lead()).not.toBeNull()
    await act(async () => head('Settings').click())
    expect(path('Settings')).toEqual(['Settings'])
    expect(head('Settings').getAttribute('aria-label')).toBe('Close settings')
    await done()
  } finally {
    if (width) Object.defineProperty(page.HTMLElement.prototype, 'clientWidth', width)
    else delete (page.HTMLElement.prototype as { clientWidth?: number }).clientWidth
  }
})

for (const [screen, title] of [
  ['usage', 'Plan Usage'],
  ['agents', 'Agents'],
] as const) {
  test(`${screen} opens Settings on ${title}, and Close goes to the chat`, async () => {
    const { done } = await shown(screen)
    expect(section()).toBe(title)
    expect(head('Settings').getAttribute('aria-label')).toBe('Close settings')
    await act(async () => head('Settings').click())
    expect(dialog('Settings')).toBeNull()
    await done()
  })
}

test('the commit message rules are typed in General, kept as the field is left', async () => {
  const { posted, done } = await shown('daemon')
  const general = [...page.document.querySelectorAll('.lx-settings-place')].find(
    (button) => button.textContent === 'General',
  ) as unknown as HTMLButtonElement
  await act(async () => general.click())
  expect(section()).toBe('General')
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
  expect(dialog('Settings')).not.toBeNull()
  // A route told after it, with nothing asked (the host showing a chat), shuts it.
  await act(async () => root.render(tree({ screen: 'daemon', n: 1 })))
  expect(dialog('Settings')).toBeNull()
  // Asked again, it opens again.
  await act(async () => root.render(tree({ screen: 'daemon', n: 2 })))
  expect(dialog('Settings')).not.toBeNull()
  await act(async () => root.unmount())
  element.remove()
})
