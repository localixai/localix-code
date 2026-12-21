/**
 * The first screen as a person walks it: the picture's words and the places (the phone's only
 * where the app runs a server, no Skip inside a window with no machine), each place a step of the
 * page's history that Back leaves for the choice, a step opened from a new chat with the choice
 * still behind it, Set up taking the agents chosen to the install, which Back does not leave and
 * which opens the chat once its server runs, and the way to a computer: the app, and the command
 * line under Without the App, as Add Your Computer offers them.
 */
import type { PhoneCatalog, PhoneServer, PhoneServers } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { FirstScreen } from '../src/first-run/first-screen.tsx'
import type { FirstScreenProps } from '../src/first-run/first-screen.tsx'
import { stepOfEntry } from '../src/first-run/first-steps.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

const CATALOG: PhoneCatalog = {
  base: 132_000_000,
  ready: false,
  agents: [
    { id: 'claude', label: 'Claude Code', megabytes: 70 },
    { id: 'codex', label: 'Codex', megabytes: 60 },
    { id: 'llx', label: 'Localix CLI', megabytes: 20 },
  ],
  keys: [],
}

const SERVER: PhoneServer = {
  id: 's1',
  name: 'This Phone',
  agents: ['claude'],
  port: null,
  phase: 'installing',
  why: null,
  job: null,
  installed: false,
  versions: {
    ubuntu: null,
    node: null,
    localixd: null,
    system: null,
    agents: {},
    refused: null,
  },
  offer: { layers: [], urgent: false },
  waiting: false,
}

/** A shell whose servers a test sets, telling the page as the real one does. */
function shell() {
  let state: { readonly servers: readonly PhoneServer[] } = { servers: [] }
  const listeners = new Set<() => void>()
  const made: (readonly string[])[] = []
  const fake = {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    catalog: () => Promise.resolve(CATALOG),
    start: () => Promise.resolve(),
  } as unknown as PhoneServers
  const set = (next: readonly PhoneServer[]) => {
    state = { servers: next }
    for (const listener of listeners) listener()
  }
  return { fake, made, set }
}

const text = () => page.document.body.textContent ?? ''
const button = (name: string) =>
  [...page.document.querySelectorAll('button')].find(
    (each) =>
      each.getAttribute('aria-label') === name ||
      each.textContent?.trim() === name ||
      (each.getAttribute('role') === 'switch' && (each.textContent ?? '').includes(name)),
  ) as unknown as HTMLButtonElement | undefined
const press = (name: string) =>
  act(async () => {
    const found = button(name)
    if (found === undefined) throw new Error(`no button ${name}: ${text()}`)
    found.click()
  })
/** The shell's Back, as the history gives it: the entry behind the one shown. */
const popTo = (state: { readonly setup: string }) =>
  act(async () => {
    page.window.dispatchEvent(new page.PopStateEvent('popstate', { state }))
  })

/** The screen as a host gives it; `bare` leaves out this phone's server and Skip, as a window with
 *  no machine on a computer gives it. */
async function render(over: Partial<FirstScreenProps> = {}, bare = false) {
  page.document.body.innerHTML = ''
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const { fake, made, set } = shell()
  const opened: string[] = []
  const props: FirstScreenProps = {
    phone: {
      servers: fake,
      marks: {},
      setting: null,
      create: (agents) => {
        made.push(agents)
        set([{ ...SERVER, agents: [...agents] }])
        return Promise.resolve(SERVER.id)
      },
      ready: (id) => opened.push(id),
    },
    first: 'start',
    skip: () => undefined,
    ...over,
  }
  const { phone: _phone, skip: _skip, ...rest } = props
  await act(async () => root.render(<FirstScreen {...(bare ? rest : props)} />))
  return { made, set, opened, root }
}

test('the first screen: the lab’s mark, its sentence, the two places and Skip', async () => {
  await render()
  expect(page.document.querySelector('.lx-first-top > .lx-empty-mark')).not.toBeNull()
  expect(text()).toContain('Localix Code')
  expect(text()).toContain('Where should your agents run?')
  expect(button('On this phoneEverything installs inside this app.')).toBeDefined()
  expect(text()).toContain('Add your Mac or PC to your account.')
  expect(button('Skip for Now')).toBeDefined()
})

test('inside a window with no machine: no Skip, and no phone card where the app runs no server', async () => {
  const { root } = await render({}, true)
  expect(text()).toContain('Where should your agents run?')
  expect(button('Skip for Now')).toBeUndefined()
  expect(text()).not.toContain('On this phone')
  await press('On your computerAdd your Mac or PC to your account.')
  expect(page.document.querySelector('.lx-first-head-title')?.textContent).toBe('On your computer')
  expect(text()).toContain('Install Localix Code on your computer')
  await popTo({ setup: 'start' })
  expect(text()).toContain('Where should your agents run?')
  await act(async () => root.unmount())
})

test('a place is a step of the history, and Back leaves it for the choice', async () => {
  await render()
  await press('On this phoneEverything installs inside this app.')
  expect(stepOfEntry(page.window.history.state)).toBe('phone')
  expect(page.document.querySelector('.lx-first-head-title')?.textContent).toBe('On this phone')
  expect(text()).toContain('Everything runs inside this app. About 282 MB to download.')
  expect(text()).toContain('About 70 MB')
  await popTo({ setup: 'start' })
  expect(text()).toContain('Where should your agents run?')
  expect(page.document.querySelector('.lx-first-step')?.getAttribute('data-way')).toBe('back')
})

test('a step opened from a new chat has the choice behind its Back', async () => {
  await render({ first: 'computer' })
  expect(stepOfEntry(page.window.history.state)).toBe('computer')
  expect(page.document.querySelector('.lx-first-head-title')?.textContent).toBe('On your computer')
  await popTo({ setup: 'start' })
  expect(text()).toContain('Skip for Now')
})

test('Set up takes the agents chosen to the install, which Back does not leave', async () => {
  const { made, set, opened } = await render({ first: 'phone' })
  await press('Codex')
  await press('Set up')
  expect(made).toEqual([['claude', 'llx']])
  expect(text()).toContain('Installing Ubuntu')
  await popTo({ setup: 'phone' })
  expect(text()).toContain('Installing Ubuntu')
  expect(opened).toEqual([])
  await act(async () => set([{ ...SERVER, phase: 'running', installed: true }]))
  expect(opened).toEqual(['s1'])
})

test('the way to a computer is the app, the command line under Without the App, never a code', async () => {
  await render({ first: 'computer' })
  expect(page.document.querySelectorAll('input').length).toBe(0)
  expect(text()).toContain('Install Localix Code on your computer and sign in with this account.')
  expect(text()).toContain('Download for Mac')
  expect(page.document.querySelector('details summary')?.textContent).toBe('Without the App')
  expect(text()).toContain('curl -fsSL https://dl.localix.ai/install.sh | sh')
  expect(text()).not.toContain('Connect')
})

test('signing in is no card of the first screen: the account comes before it', async () => {
  const { root } = await render({}, true)
  expect(text()).not.toContain('Sign in to Localix Account')
  await act(async () => root.unmount())
})
