/**
 * Window chrome declutter, sidebar footer actions, and redesigned shut left rail (`ShutSide`):
 * - `TitleBar` shows only Create (`+`), Event Center (`🔔`), and More Window Actions (`⋯`) at
 *   rest (no Tab History button), with Session History, Tab History and Buy Us a Coffee inside `⋯`.
 * - `ShutSide` shows `Show the sidebar` at top, section jumps (`Sessions`, `Files`, `Git`, plus
 *   `Show Terminal` when a project is open) in the middle, and `Settings` right above the avatar
 *   at the foot, all with uniform 16px glyphs.
 * - `Side` keeps `Settings` and `Show Terminal` one click away in its footer beside the account
 *   row, and keeps them visible even when the host draws the account in its own place.
 */
import { NO_ACCOUNT } from '@localix-code/contracts'
import type { LocalixAccountView } from '@localix-code/contracts'
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act, createRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { STILL } from '../src/files/project-moves.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { NO_DOCS } from '../src/workspace/docs.ts'
import type { Work } from '../src/workspace/front.ts'
import { ShutSide } from '../src/workspace/shut-side.tsx'
import { Side } from '../src/workspace/side.tsx'
import type { SideView } from '../src/workspace/side-views.ts'
import { TitleBar } from '../src/workspace/title-bar.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
})
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const nothing = (): void => undefined

const ACCOUNT: LocalixAccountView = {
  ...NO_ACCOUNT,
  state: 'signedIn',
  name: 'Ana Lima',
  email: 'ana@example.com',
}

const READERS = {
  files: {
    root: '/work/app',
    read: async () => '',
    write: async () => undefined,
  },
  list: async () => [],
  changes: async () => [],
  git: {
    status: async () => ({ repository: true, branch: 'main', files: [] }),
    diff: async () => '',
    stage: async () => undefined,
    unstage: async () => undefined,
    discard: async () => undefined,
    commit: async () => undefined,
    branches: async () => [],
    checkout: async () => undefined,
    createBranch: async () => undefined,
    sync: async () => undefined,
  },
  watch: () => nothing,
} as unknown as WorkspaceReaders

function makeStore() {
  return createPageStore({ post: nothing, saved: null, save: nothing })
}

async function mountNode(node: React.ReactNode, ownAccount = false) {
  const store = makeStore()
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={{ ownAccount }}>{node}</SlotsProvider>
      </HostProvider>,
    ),
  )
  return host
}

test('ShutSide renders section jumps, Terminal when project is open, and Settings above account with uniform 16px icons', async () => {
  const calls: string[] = []
  const host = await mountNode(
    <ShutSide
      open={() => void calls.push('open')}
      offered={['sessions', 'files', 'git']}
      view="files"
      showSide={(view: SideView) => void calls.push(`side:${view}`)}
      terminal={() => void calls.push('terminal')}
      settings={() => void calls.push('settings')}
      layer={null}
      pull={nothing}
      account={ACCOUNT}
    />,
  )
  const navButtons = [...host.querySelectorAll<HTMLButtonElement>('button.lx-shut-tile')]
  expect(navButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Show the sidebar',
    'Sessions',
    'Files',
    'Git',
    'Show Terminal',
    'Settings',
  ])
  for (const button of navButtons) {
    const icon = button.querySelector<HTMLElement>('.lx-icon')
    expect(icon?.style.width).toBe('var(--lx-glyph, 16px)')
    expect(icon?.style.height).toBe('var(--lx-glyph, 16px)')
  }
  const active = host.querySelector('button.lx-shut-tile[data-on]')
  expect(active?.getAttribute('aria-label')).toBe('Files')
  const footButtons = [...host.querySelectorAll('.lx-shut-foot button')].map((el) =>
    el.getAttribute('aria-label'),
  )
  expect(footButtons).toEqual(['Settings', 'Localix Account'])
  await act(async () => navButtons[0]?.click())
  await act(async () => navButtons[3]?.click())
  await act(async () => navButtons[4]?.click())
  await act(async () => navButtons[5]?.click())
  expect(calls).toEqual(['open', 'side:git', 'terminal', 'settings'])
})

test('ShutSide hides Files, Git, and Terminal when no project is open and highlights Settings when active', async () => {
  const host = await mountNode(
    <ShutSide
      open={nothing}
      offered={['sessions']}
      view="git"
      showSide={nothing}
      terminal={null}
      settings={nothing}
      layer="settings"
      pull={nothing}
      account={null}
    />,
  )
  const labels = [...host.querySelectorAll<HTMLButtonElement>('button.lx-shut-tile')].map((b) =>
    b.getAttribute('aria-label'),
  )
  expect(labels).toEqual(['Show the sidebar', 'Sessions', 'Settings'])
  expect(host.querySelector('button.lx-shut-tile[data-on]')?.getAttribute('aria-label')).toBe(
    'Settings',
  )
  expect(host.querySelector('.lx-acct')).toBeNull()
})

test('TitleBar omits Tab History at rest and keeps Session History and Buy Us a Coffee in More Window Actions', async () => {
  const calls: string[] = []
  const store = makeStore()
  const host = await mountNode(
    <TitleBar
      lead={<span>Studio</span>}
      store={store}
      find={{
        open: false,
        scope: 'All',
        set: nothing,
        finder: createRef<HTMLButtonElement>(),
        sessionSearch: createRef<HTMLInputElement>(),
        chats: () => void calls.push('chats'),
        eventsAsk: null,
        history: nothing,
        historyAsk: null,
      }}
      front={{
        chatFront: true,
        chatOpen: true,
        closeChat: nothing,
        showChat: () => void calls.push('chat'),
        open: nothing,
        show: nothing,
        toDoc: nothing,
        toChat: nothing,
      }}
      work={{ docs: NO_DOCS } as Work}
      terminal={{
        adding: false,
        failure: null,
        show: nothing,
        add: () => void calls.push('terminal'),
        addIn: nothing,
        addBeside: nothing,
        shellOff: null,
      }}
      places={{ chats: nothing, page: (next) => void calls.push(`page:${next}`) }}
      toggle={() => void calls.push('toggle')}
      visible
      phone={null}
      project
      layer={null}
      support={() => void calls.push('support')}
    />,
  )
  const actions = [...host.querySelectorAll<HTMLButtonElement>('#end button.lx-window-action')].map(
    (button) => button.getAttribute('aria-label'),
  )
  expect(actions).toHaveLength(3)
  expect(actions[0]).toBe('Create')
  expect(actions[1]).toContain('Event Center')
  expect(actions[2]).toBe('More Window Actions')
  expect(actions.some((name) => name?.includes('Tab History'))).toBe(false)

  const more = host.querySelector<HTMLButtonElement>(
    '#end button[aria-label="More Window Actions"]',
  )
  await act(async () => more?.click())
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
    (item) => item.textContent,
  )
  expect(items).toContain('Session History')
  expect(items).toContain('Tab History')
  expect(items).toContain('Buy Us a Coffee')
  const coffee = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === 'Buy Us a Coffee',
  )
  await act(async () => coffee?.click())
  expect(calls).toEqual(['support'])
})

test('Side footer keeps Terminal and Settings one click away even without an account row', async () => {
  const calls: string[] = []
  const store = makeStore()
  const host = await mountNode(
    <Side
      store={store}
      readers={READERS}
      folder="/work/app"
      view="sessions"
      setView={nothing}
      openFile={nothing}
      openDiff={nothing}
      chosen={null}
      changed={STILL}
      fold={nothing}
      account={false}
      sessionSearch={createRef<HTMLInputElement>()}
      renamed={nothing}
      newSession={nothing}
      devices={{ front: null, open: nothing, beside: null }}
      terminal={() => void calls.push('terminal')}
      settings={() => void calls.push('settings')}
    />,
    true,
  )
  const foot = host.querySelector('.lx-side-foot')
  expect(foot).not.toBeNull()
  const terminal = foot?.querySelector<HTMLButtonElement>('button[aria-label="Show Terminal"]')
  const settings = foot?.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')
  expect(terminal).not.toBeNull()
  expect(settings).not.toBeNull()
  await act(async () => terminal?.click())
  await act(async () => settings?.click())
  expect(calls).toEqual(['terminal', 'settings'])
})
