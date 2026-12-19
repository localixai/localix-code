/**
 * The Git panel: the branch row, the message field with its one commit button, the changes grouped
 * as Staged Changes and Changes with each file's actions, and the last operation's failure said as
 * a toast. Every operation is asked of the host's port and the panel reads again when it answers,
 * or when the project tells a change.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { MotionGlobalConfig } from 'motion/react'

import type { Entry, Failure, GitOp, State } from '@localix-code/view/git'

import { CommitBox, commitOf } from '../src/git/commit-box.tsx'
import { GitPanel } from '../src/git/git-panel.tsx'
import type { GitPort } from '../src/git/git-panel.tsx'
import { dismissToast, onToast, toastNow } from '../src/toast/store.ts'

// The More menu opens with motion: settled at once in a test page.
MotionGlobalConfig.skipAnimations = true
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
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
/** Every root this file draws, unmounted before its page closes: a panel left mounted follows the
 *  shared stores (the Git list's mode) into the files after this one, which write them. */
const roots: Root[] = []
const mount = (node: HTMLElement): Root => {
  const root = createRoot(node)
  roots.push(root)
  return root
}
afterAll(async () => {
  await act(async () => roots.forEach((root) => root.unmount()))
  await page.happyDOM.close()
})

const entry = (path: string, status: Entry['status']): Entry => ({
  path,
  from: null,
  status,
  picture: null,
  added: 3,
  removed: 1,
})

const STATE: State = {
  seq: 1,
  repo: 'ok',
  branch: 'main',
  head: 'abc',
  detached: false,
  upstream: 'origin/main',
  ahead: 1,
  behind: 0,
  remote: true,
  operation: null,
  lastCommit: { summary: 'First', pushed: false },
  branches: [
    { name: 'main', current: true },
    { name: 'dev', current: false },
  ],
  conflicts: [],
  staged: [entry('src/a.ts', 'M')],
  changes: [entry('src/b.ts', 'M'), entry('new.ts', 'U')],
  more: 0,
  busy: null,
  error: null,
}

function port(states: State[], failures: (Failure | null)[] = []) {
  const asked: GitOp[] = []
  let reads = 0
  const git: GitPort = {
    read: async (seq) => ({ ...(states[Math.min(reads++, states.length - 1)] ?? STATE), seq }),
    run: async (op) => {
      asked.push(op)
      return failures.shift() ?? null
    },
  }
  return { git, asked, reads: () => reads }
}

async function draw(git: GitPort, opened: string[] = [], tick = 0) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = mount(node)
  const render = async (at: number) =>
    act(async () => {
      root.render(<GitPanel git={git} tick={at} openDiff={(path) => opened.push(path)} />)
    })
  await render(tick)
  return { node, render }
}

const button = (node: HTMLElement, label: string) => {
  const found = Array.from(node.querySelectorAll('button')).find(
    (one) => one.getAttribute('aria-label') === label || one.textContent?.trim() === label,
  )
  if (!found) throw new Error(`no ${label}`)
  return found
}

test('the panel shows the branch, the groups and each file with its letter', async () => {
  const { git } = port([STATE])
  const { node } = await draw(git)
  const text = node.textContent ?? ''
  expect(text).toContain('main')
  expect(text).toContain('Staged Changes')
  expect(text).toContain('Changes')
  expect(text).toContain('a.ts')
  expect(text).toContain('new.ts')
  expect(button(node, 'Commit').disabled).toBe(true)
})

test('a row stages, unstages and opens its diff; the panel reads again after', async () => {
  const { git, asked, reads } = port([STATE])
  const opened: string[] = []
  const { node } = await draw(git, opened)
  const before = reads()
  const row = (name: string) =>
    Array.from(node.querySelectorAll('[role="treeitem"]')).find((one) =>
      one.textContent?.includes(name),
    ) as HTMLElement
  await act(async () =>
    (row('b.ts').querySelector('[data-ask="stage"]') as HTMLButtonElement).click(),
  )
  await act(async () =>
    (row('a.ts').querySelector('[data-ask="unstage"]') as HTMLButtonElement).click(),
  )
  await act(async () => row('b.ts').click())
  expect(asked).toEqual([
    { op: 'stage', paths: ['src/b.ts'] },
    { op: 'unstage', paths: ['src/a.ts'] },
  ])
  expect(opened).toEqual(['src/b.ts'])
  expect(reads()).toBeGreaterThan(before)
})

async function drawCommit(state: State, message: string, commit = (_amend: boolean) => undefined) {
  const node = document.createElement('div')
  document.body.append(node)
  const props = { state, message, write: () => undefined, commit, busy: null }
  await act(async () => mount(node).render(<CommitBox {...props} />))
  return node
}

test('the commit button commits what the message says; off with nothing to commit', async () => {
  const asked: boolean[] = []
  const node = await drawCommit(STATE, 'Add a', (amend) => {
    asked.push(amend)
  })
  await act(async () => button(node, 'Commit').click())
  expect(asked).toEqual([false])
  expect(commitOf(STATE, ' Add a ', false)).toEqual({
    op: 'commit',
    message: 'Add a',
    amend: false,
    tracked: false,
  })
  const tracked = { ...STATE, staged: [] }
  expect(commitOf(tracked, 'Fix', false)).toMatchObject({ tracked: true })
  expect(commitOf(STATE, '', false)).toBeNull()
  expect(commitOf({ ...tracked, changes: [entry('new.ts', 'U')] }, 'x', false)).toBeNull()
  expect(commitOf(STATE, '', true)).toMatchObject({ amend: true, tracked: false })
})

test('a failed operation is a toast with Git’s line, never a block in the panel', async () => {
  const failed: Failure = {
    title: 'Push rejected',
    line: 'error: failed to push',
    output: 'error: failed to push',
    hint: 'Pull first, then push.',
  }
  const { git } = port([{ ...STATE, ahead: 0, upstream: null }], [failed])
  const { node } = await draw(git)
  await act(async () => button(node, 'Publish').click())
  expect(toastNow()).toMatchObject({
    text: 'Push rejected: error: failed to push. Pull first, then push.',
    look: 'error',
  })
  expect(node.querySelector('[role="alert"]')).toBeNull()
  expect(node.querySelector('.git-error')).toBeNull()
  dismissToast(toastNow()?.id ?? 0)
})

test('a status that cannot be read is said once as a toast, not again at each read', async () => {
  const broken = { ...STATE, error: { title: 'Status failed', line: 'Invalid params', output: '' } }
  const { git } = port([broken])
  const told: string[] = []
  const stop = onToast(() => told.push(toastNow()?.text ?? ''))
  const { node, render } = await draw(git)
  await render(1)
  await render(2)
  expect(told.filter((text) => text === 'Status failed: Invalid params')).toHaveLength(1)
  expect(node.querySelector('[role="alert"]')).toBeNull()
  stop()
  dismissToast(toastNow()?.id ?? 0)
})

test('outside a repository it offers to initialize one; a tick reads again', async () => {
  const bare = { ...STATE, repo: 'none' as const, staged: [], changes: [] }
  const { git, asked, reads } = port([bare])
  const { node, render } = await draw(git)
  expect(node.textContent).toContain('No Git Repository')
  await act(async () => button(node, 'Initialize Repository').click())
  expect(asked).toEqual([{ op: 'init' }])
  const before = reads()
  await render(1)
  expect(reads()).toBeGreaterThan(before)
})

test('a project of several repositories names the one shown and opens its files in the project', async () => {
  const repos = [
    { folder: 'api', name: 'api', branch: 'main', changes: 0 },
    { folder: 'web', name: 'web', branch: 'dev', changes: 2 },
  ]
  const picked: string[] = []
  const { git } = port([{ ...STATE, repos, at: 'api' }])
  const many: GitPort = { ...git, pick: (folder) => picked.push(folder) }
  const opened: string[] = []
  const { node } = await draw(many, opened)
  expect(button(node, 'Repository api, 1 other with changes')).toBeDefined()
  const row = Array.from(node.querySelectorAll('[role="treeitem"]')).find((one) =>
    one.textContent?.includes('b.ts'),
  ) as HTMLElement
  await act(async () => row.click())
  expect(opened).toEqual(['api/src/b.ts'])
})

test('the repository band refreshes from More and deleted files retain both counts in the tree', async () => {
  const gone = { ...entry('src/old.md', 'D'), added: 0, removed: 222 }
  const { git, reads } = port([{ ...STATE, upstream: null, remote: false, changes: [gone] }])
  const { node } = await draw(git)
  // Nothing to sync: no lone refresh glyph in the band, Refresh is More's.
  expect(node.querySelector('[aria-label="Refresh"]')).toBeNull()
  const before = reads()
  await act(async () => button(node, 'More Git Actions').click())
  const refresh = [
    ...document.querySelectorAll<HTMLElement>('[role=menuitem], [role=option]'),
  ].find((item) => item.textContent?.trim() === 'Refresh')
  await act(async () => refresh?.click())
  expect(reads()).toBeGreaterThan(before)
  expect(node.querySelector('.gr-name[data-gone]')?.textContent).toBe('old.md')
  expect(node.textContent).toContain('+0 −222')
  expect(node.querySelector('.git-compose .git-commit')).toBe(button(node, 'Commit'))
})

test('a commit message belongs only to its repository and survives a round trip', async () => {
  const { git } = port([
    { ...STATE, at: 'api' },
    { ...STATE, at: 'web' },
    { ...STATE, at: 'api' },
  ])
  const { node, render } = await draw(git)
  const field = () => node.querySelector('textarea')
  await act(async () => {
    const input = field()
    if (!input) throw Error('missing message')
    input.value = 'Fix API'
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  expect(field()?.value).toBe('Fix API')
  await render(1)
  expect(field()?.value).toBe('')
  await render(2)
  expect(field()?.value).toBe('Fix API')
})

test("a change's row drags as the project's file only where the project's folder is known", async () => {
  const { git } = port([{ ...STATE, at: 'api', changes: [entry('src/a.ts', 'M')] }])
  const loose = await draw(git)
  // No folder: nothing drags, so a finger's long press opens the row's sheet at the hold.
  expect(loose.node.querySelector('.gr-file')?.getAttribute('draggable')).toBeNull()
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () =>
    mount(node).render(<GitPanel git={git} root="/work/app" tick={0} openDiff={() => undefined} />),
  )
  expect(node.querySelector('.gr-file')?.getAttribute('draggable')).toBe('true')
})

test('the sync button hides zero counters and keeps its accessible label', async () => {
  for (const [behind, ahead, label, text] of [
    [0, 0, 'Fetch', ''],
    [0, 1, 'Push 1 Commit', '1'],
    [2, 0, 'Pull 2 Commits', '2'],
    [2, 3, 'Pull 2 Commits', '23'],
  ] as const) {
    const { node } = await draw(port([{ ...STATE, behind, ahead }]).git)
    const sync = button(node, label)
    expect(sync.textContent?.trim()).toBe(text)
    expect(sync.getAttribute('title')).toBe(label)
  }
})

test('the commit bar shows scope in its placeholder and an icon-only submit button', async () => {
  const staged = await drawCommit(STATE, '')
  const off = button(staged, 'Commit')
  expect(staged.querySelector('textarea')?.getAttribute('placeholder')).toBe('Message · 1 staged')
  expect(staged.querySelector('.git-compose-foot')).toBeNull()
  expect(staged.querySelector('.git-compose')?.hasAttribute('data-multi')).toBe(false)
  expect(off.classList.contains('go')).toBe(false)
  expect([off.textContent?.trim(), Boolean(off.querySelector('.codicon-check'))]).toEqual([
    '',
    true,
  ])
  expect(off.title).toBe('Write a message to commit')
  const tracked = await drawCommit({ ...STATE, staged: [] }, 'Fix\nBody')
  const ready = button(tracked, 'Commit Tracked')
  expect(tracked.querySelector('textarea')?.getAttribute('placeholder')).toBe('Message · 1 tracked')
  expect(tracked.querySelector('.git-compose')?.hasAttribute('data-multi')).toBe(true)
  expect([ready.classList.contains('go'), ready.textContent?.trim()]).toEqual([true, ''])
  expect(ready.querySelector('.codicon-check')).not.toBeNull()
  expect(ready.title).toContain('Commit Tracked')
})
