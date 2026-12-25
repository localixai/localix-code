/**
 * The composer's branch chip in a workspace: its ask (`branches`) shows the Git view and leaves
 * an ask to open the branch menu, which the Git view's branch row opens once (its branches and
 * New Branch…), and spends, so the menu does not open again by itself.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { State } from '@localix-code/view/git'

import type { MenuAsk } from '../src/controls/menu.tsx'
import type { FilesPort } from '../src/files/files-port.ts'
import { GitPanel } from '../src/git/git-panel.tsx'
import type { AskedShows } from '../src/workspace/asks.ts'
import { createWorkspaceAsks, useWorkspaceAsks } from '../src/workspace/asks.ts'
import type { SideView } from '../src/workspace/side-views.ts'
import { until } from './support/until.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    ResizeObserver: page.ResizeObserver,
    MutationObserver: page.MutationObserver,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const STATE: State = {
  seq: 1,
  repo: 'ok',
  branch: 'fix/login',
  head: 'abc',
  detached: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  remote: false,
  operation: null,
  lastCommit: null,
  branches: [
    { name: 'fix/login', current: true },
    { name: 'main', current: false },
  ],
  conflicts: [],
  staged: [],
  changes: [],
  more: 0,
  busy: null,
  error: null,
}

const git = { read: async (seq: number) => ({ ...STATE, seq }), run: async () => null }

async function drawn(children: React.ReactNode) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(children))
  return { node, root }
}

const menuWords = () =>
  [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].map((item) =>
    item.textContent?.trim(),
  )

test('the branches ask shows Git and leaves the branch menu to open, spent once taken', async () => {
  const asks = createWorkspaceAsks()
  const shown: SideView[] = []
  let left: AskedShows | null = null
  function Probe() {
    left = useWorkspaceAsks(asks, {
      open: () => undefined,
      tabAt: () => null,
      showSide: (view) => shown.push(view),
      files: {} as FilesPort,
    })
    return null
  }
  await drawn(<Probe />)
  await act(async () => asks.ask({ kind: 'branches' }))
  expect(shown).toEqual(['git'])
  const menu = (left as AskedShows | null)?.branchMenu
  expect(menu).not.toBeNull()
  await act(async () => menu?.asked())
  expect((left as AskedShows | null)?.branchMenu).toBeNull()
})

test("an ask to open the branch menu opens the Git view's, once", async () => {
  let taken = 0
  const ask: MenuAsk = { asked: () => (taken += 1) }
  const { root } = await drawn(
    <GitPanel git={git} tick={0} openDiff={() => undefined} branchMenu={ask} />,
  )
  await until(
    () =>
      document.querySelector('button[aria-label="fix/login"]')?.getAttribute('aria-expanded') ===
      'true',
    'the branch menu',
  )
  expect(menuWords()).toEqual(['fix/login', 'main', 'New Branch…'])
  expect(taken).toBe(1)
  await act(async () =>
    root.render(<GitPanel git={git} tick={1} openDiff={() => undefined} branchMenu={ask} />),
  )
  expect(taken).toBe(1)
})
