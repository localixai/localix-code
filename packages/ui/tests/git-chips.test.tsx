/**
 * The Git chips over the composer: the branch with what is to push and pull, the changes with
 * their lines, each drawn only where the host does what it opens, nothing where the workspace is
 * no repository; the branch asks the host's picker at its own place, the changes its Git view.
 * Where the chips stood for a folder, their place is kept at the next load until its Git is read,
 * so the composer under them does not move as they come. Where a sheet of where to work answers,
 * the project's pill leads the row and opens it.
 */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'

import type { GitView, HostAbility, Intent, WorkspaceView } from '@localix-code/contracts'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { GitChips } from '../src/dock/git-chips.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { gitChips } from '../src/lib/git-chips.ts'
import { closeWhere, useWhereMount, whereShown } from '../src/workspace/where.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    ResizeObserver: page.ResizeObserver,
    localStorage: page.localStorage,
    MutationObserver: page.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

// Every root is unmounted after its test, so none is left listening once the page shuts.
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    closeWhere()
    for (const root of roots.splice(0)) root.unmount()
  })
})

/** Stands for the window's sheet: while it is mounted, the pill has a sheet to open. */
function Sheet() {
  useWhereMount()
  return null
}

/** The page is a phone's window, or a window on a desk. */
function asPhone(is: boolean): void {
  const media = {
    matches: is,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }
  Object.assign(globalThis, { matchMedia: () => media })
  page.document.documentElement.dataset['look'] = 'window'
}

const GIT: GitView = {
  branch: 'main',
  head: '0123abc',
  ahead: 2,
  behind: 1,
  added: 120,
  removed: 34,
}
const space = (
  git: GitView | null,
  changes: number,
  more: Partial<WorkspaceView> = {},
): WorkspaceView => ({
  folders: [{ name: 'shop', path: '/w/shop' }],
  problems: { errors: 0, warnings: 0 },
  changes,
  git,
  gitKnown: true,
  ...more,
})

function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

async function draw(
  workspace: WorkspaceView,
  can: readonly HostAbility[],
  posted: Intent[] = [],
  sheet = false,
): Promise<HTMLElement> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const react = createRoot(root as unknown as Element)
  roots.push(react)
  await act(async () => {
    react.render(
      <HostProvider value={recording(posted)}>
        <AbilitiesProvider
          value={{ intents: can, context: [], bindings: {}, dropHint: null, daemon: [] }}
        >
          {sheet ? <Sheet /> : null}
          <GitChips workspace={workspace} />
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return root as unknown as HTMLElement
}

test('the chips say the branch, what is to push and pull, and the lines changed', () => {
  const chips = gitChips(GIT, 5)
  expect(chips?.branch).toEqual({
    label: 'main',
    ahead: 2,
    behind: 1,
    tip: 'Branch main, 2 commits to push, 1 commit to pull: switch branches',
  })
  expect(chips?.changes?.tip).toBe('5 changed files, 120 lines added, 34 removed: show them in Git')
  const detached = gitChips(
    { ...GIT, branch: null, ahead: 0, behind: 0, added: null, removed: null },
    1,
  )
  expect(detached?.branch.tip).toBe('Detached at 0123abc: switch branches')
  expect(detached?.changes?.tip).toBe('1 changed file: show it in Git')
  expect(gitChips(GIT, 0)?.changes).toBeNull()
  expect(gitChips(null, 3)).toBeNull()
})

test('a host that picks branches and shows its Git gets both chips, and each asks it', async () => {
  const posted: Intent[] = []
  const root = await draw(space(GIT, 5), ['branch.pick', 'changes.show'], posted)
  const buttons = [...root.querySelectorAll('button')]
  expect(buttons.map((button) => button.textContent)).toEqual(['main↑2↓1', '+120−34'])
  await act(async () => {
    for (const button of buttons) button.click()
  })
  expect(posted.map((intent) => intent.type)).toEqual(['branch.pick', 'changes.show'])
})

test('a host that does neither gets no chips; no repository, no row', async () => {
  expect((await draw(space(GIT, 5), [])).querySelector('.lx-git-chips')).toBeNull()
  expect(
    (await draw(space(null, 5), ['branch.pick', 'changes.show'])).querySelector('.lx-git-chips'),
  ).toBeNull()
})

test('nothing changed: the branch alone', async () => {
  const root = await draw(space(GIT, 0), ['branch.pick', 'changes.show'])
  expect(root.querySelectorAll('button').length).toBe(1)
})

test('a narrow chat scrolls the chips sideways, the branch named whole', async () => {
  const long = { ...GIT, branch: 'feature/a-branch-named-at-length' }
  const root = await draw(space(long, 5), ['branch.pick', 'changes.show'])
  const row = root.querySelector('.lx-git-chips')
  // The ui's one sideways row: no chip gives up its width, an edge with more past it fades.
  expect(row?.classList.contains('lx-across')).toBe(true)
  expect(row?.querySelector('.lx-git-chip-name')?.textContent).toBe(
    'feature/a-branch-named-at-length',
  )
})

test('a folder whose chips stood keeps their place until its Git is read again', async () => {
  const can: readonly HostAbility[] = ['branch.pick', 'changes.show']
  const unread = { gitKnown: false }
  const fresh = { folders: [{ name: 'fresh', path: '/w/fresh' }] }
  // Never seen with chips: nothing is kept for it.
  const never = await draw(space(null, 0, { ...unread, ...fresh }), can)
  expect(never.querySelector('.lx-git-chips')).toBeNull()
  // Seen with them once.
  await draw(space(GIT, 5, fresh), can)
  const kept = (await draw(space(null, 0, { ...unread, ...fresh }), can)).querySelector(
    '.lx-git-chips',
  )
  expect(kept?.getAttribute('aria-hidden')).toBe('true')
  expect(kept?.querySelectorAll('button').length).toBe(0)
  // Another folder keeps nothing of this one's.
  const other = space(null, 0, { ...unread, folders: [{ name: 'docs', path: '/w/docs' }] })
  expect((await draw(other, can)).querySelector('.lx-git-chips')).toBeNull()
})

test('read as no repository, the place is given up, now and at the next load', async () => {
  const can: readonly HostAbility[] = ['branch.pick', 'changes.show']
  await draw(space(GIT, 5), can)
  expect((await draw(space(null, 0), can)).querySelector('.lx-git-chips')).toBeNull()
  expect(
    (await draw(space(null, 0, { gitKnown: false }), can)).querySelector('.lx-git-chips'),
  ).toBeNull()
})

test('on a phone, with a sheet to open, the project pill leads, even out of a repository', async () => {
  const can: readonly HostAbility[] = ['branch.pick', 'changes.show']
  const wide = await draw(space(GIT, 5), can, [], true)
  // A window's title says the project already.
  expect(wide.textContent).not.toContain('shop')
  asPhone(true)
  const root = await draw(space(GIT, 5), can, [], true)
  const pill = root.querySelector('button')
  expect(pill?.getAttribute('aria-label')).toBe('Project shop, change')
  expect(pill?.getAttribute('aria-haspopup')).toBe('dialog')
  await act(async () => pill?.click())
  expect(whereShown()).toBe(true)
  const plain = await draw(space(null, 0), can, [], true)
  expect([...plain.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['shop'])
  asPhone(false)
})
