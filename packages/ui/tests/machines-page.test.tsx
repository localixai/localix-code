/**
 * The machines screen as a person uses it: every machine the host lists, the one in use marked
 * and the others a press away; the machine in use as it says itself; its devices read as the
 * screen opens, each with its role and a page of its own (its role, its terminal, Remove asked
 * first); and what
 * the grant denies this device left out.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { askMachine, askSettings } from '../src/workspace/settings-at.ts'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { MachinesPage } from '../src/machines/machines-page.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { stopRoute } from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

const READY = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready', device: 'web-aaaa0000' },
  // A machine of the account's log: its devices have roles to give (`daemon-panel.tsx`, `byLog`).
  account: { ...EMPTY_STATE.account, standing: 'member' },
  system: {
    name: 'Studio',
    hostname: 'studio.local',
    os: 'darwin',
    osName: 'macOS 26.1',
    arch: 'arm64',
    cpus: 12,
    memory: 32 * 2 ** 30,
    home: '/Users/ana',
  },
  projects: [{ path: '/Users/ana/shop', name: 'shop', pinned: false, openedAt: 1, repo: true }],
  devices: {
    read: true,
    asks: [],
    devices: [
      {
        id: 'local',
        name: 'This computer',
        profile: 'owner',
        shell: 'allow',
        here: false,
        manages: true,
        fingerprint: null,
        created: null,
        lastSeen: null,
      },
      {
        id: 'web-3fa2c9d1',
        name: 'Phone',
        profile: 'work',
        shell: 'ask',
        here: false,
        manages: false,
        fingerprint: '4CYE-TXT4-4F3T-FY8J',
        created: '2026-12-01T09:00:00Z',
        lastSeen: null,
      },
    ],
  },
} satisfies ViewState

// The page shown is the window's place: each case starts from none, on the list.
afterEach(() => stopRoute())

function draw(state: ViewState, slot: MachinesSlot) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines: slot }}>
          <MachinesPage state={state} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { posted, element, done: () => act(() => root.unmount()) }
}

const buttons = (element: { querySelectorAll: (q: string) => ArrayLike<unknown> }, name: string) =>
  (Array.from(element.querySelectorAll('button')) as HTMLButtonElement[]).filter(
    (button) => button.textContent === name,
  )

const SLOT = (picked: string[]): MachinesSlot => ({
  list: [
    { id: 'this-mac', name: 'This Mac', detail: '', way: 'this' },
    { id: 'box', name: 'Build box', detail: '', way: 'relay', version: '0.8.0' },
  ],
  current: 'this-mac',
  pick: (id) => picked.push(id),
})

/** Opens the page's Advanced, where its system, log and devices wait. */
const openAdvanced = (element: { querySelector: (q: string) => unknown }) =>
  act(() => (element.querySelector('.lx-fold-line') as HTMLElement | null)?.click())

/** Opens the page of the machine named `name` from the list. */
const openRow = (element: { querySelectorAll: (q: string) => ArrayLike<unknown> }, name: string) =>
  act(() =>
    (Array.from(element.querySelectorAll('button')) as HTMLButtonElement[])
      .find(
        (button) =>
          (button.querySelector('.lx-setting-line') ?? button.querySelector('.lx-setting-name'))
            ?.textContent === name,
      )
      ?.click(),
  )

test('every machine is a row of the list; another opens its page, and from there this window', () => {
  const picked: string[] = []
  const { element, done } = draw(READY, SLOT(picked))
  const text = element.textContent ?? ''
  expect(text).toContain('In use')
  expect(text).toContain('Online')
  // A row is its name and its state: never the way to it or its engine's version (TERM-150).
  for (const word of ['Through the relay', 'localixd', 'This computer'])
    expect(text).not.toContain(word)
  openRow(element, 'Build box')
  openRow(element, 'Open in This Window')
  expect(picked).toEqual(['box'])
  done()
})

test('a way in from elsewhere opens on its page: the machine in use, one named, the list for one gone', () => {
  const { element, done } = draw(READY, SLOT([]))
  const list = () =>
    element.textContent?.includes('Build box') && element.textContent.includes('This Mac')
  act(() => askSettings('computers', true))
  expect(list()).toBe(false)
  expect(element.querySelector('.lx-dstatus')).not.toBeNull()
  act(() => askMachine('box'))
  expect(element.textContent).toContain('Open in This Window')
  act(() => askMachine('gone'))
  expect(list()).toBe(true)
  done()
})

test('the machine in use opens its whole page: its system one step away, its devices on theirs', () => {
  const { element, posted, done } = draw(READY, SLOT([]))
  openRow(element, 'This Mac')
  expect(posted).toContainEqual({ type: 'devices.read' })
  // Its system waits under Advanced, on About This Computer; its devices on their own page.
  openAdvanced(element)
  openRow(element, 'About This Computer')
  const text = element.textContent ?? ''
  // The page is titled as its row names it.
  expect(element.querySelector('h1, h2')?.textContent).toBe('About This Computer')
  expect(text).toContain('macOS 26.1 · arm64')
  expect(text).toContain('12 cores · 32 GB')
  expect(text).toContain('shop')
  act(() =>
    (element.querySelector('[aria-label="Back"]') as unknown as HTMLElement | null)?.click(),
  )
  openAdvanced(element)
  openRow(element, 'Devices')
  // The machine's own device only says what it is; the phone's row says its role and opens.
  expect(element.textContent).toContain('The person at this computer')
  openRow(element, 'Phone')
  const remove = buttons(element, 'Remove from This Computer')
  expect(remove).toHaveLength(1)
  act(() => remove[0]?.click())
  expect(posted.some((intent) => intent.type === 'devices.revoke')).toBe(false)
  const yes = buttons(page.document.body, 'Remove').at(-1)
  act(() => yes?.click())
  expect(posted).toContainEqual({ type: 'devices.revoke', device: 'web-3fa2c9d1' })
  done()
})

test('no code is made here for a new device: it joins through the account', () => {
  const { element, done } = draw(READY, SLOT([]))
  expect(buttons(element, 'Pair a Device')).toHaveLength(0)
  done()
})

test('a role given on a device’s page is asked of the machine', () => {
  const { element, posted, done } = draw(READY, SLOT([]))
  openRow(element, 'This Mac')
  openAdvanced(element)
  openRow(element, 'Devices')
  openRow(element, 'Phone')
  act(() => buttons(element, 'View')[0]?.click())
  expect(posted).toContainEqual({
    type: 'devices.role',
    device: 'web-3fa2c9d1',
    role: 'viewer',
    self: false,
  })
  act(() => buttons(element, 'Always')[0]?.click())
  expect(posted).toContainEqual({ type: 'devices.shell', device: 'web-3fa2c9d1', rule: 'allow' })
  done()
})

test('what the grant denies this device is left out', () => {
  const denied = {
    ...READY,
    connection: { ...READY.connection, denied: ['devices.manage', 'account.manage'] },
  }
  const { element, done } = draw(denied, SLOT([]))
  openRow(element, 'This Mac')
  expect(element.textContent).not.toContain('Devices')
  expect(element.textContent).not.toContain('Localix Account')
  done()
})

test('with no machine the list says so in one quiet line, and offers to add one', () => {
  const added: string[] = []
  const none: MachinesSlot = { list: [], current: 'none', pick: () => undefined }
  const { element, done } = draw(EMPTY_STATE, { ...none, add: () => added.push('add') })
  const text = element.textContent ?? ''
  expect(text).toContain('No Computers')
  act(() => buttons(element, 'Add Computer…')[0]?.click())
  expect(added).toEqual(['add'])
  done()
})
