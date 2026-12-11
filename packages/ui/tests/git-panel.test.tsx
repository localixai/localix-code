/**
 * The Git panel, as the desktop's Git view: the branch row, the message field with its one
 * commit button, the changes grouped as Staged Changes and Changes with each file's actions, and
 * the failure block of the last operation. Every operation is asked of the host's port and the
 * panel reads again when it answers, or when the project tells a change.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Entry, Failure, GitOp, State } from '@localix-code/view/git'

import { CommitBox, commitOf } from '../src/git/commit-box.tsx'
import { GitPanel } from '../src/git/git-panel.tsx'
import type { GitPort } from '../src/git/git-panel.tsx'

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
afterAll(async () => {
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
  const root = createRoot(node)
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
  await act(async () => {
    ;(row('b.ts').querySelector('[data-ask="stage"]') as HTMLButtonElement).click()
  })
  await act(async () => {
    ;(row('a.ts').querySelector('[data-ask="unstage"]') as HTMLButtonElement).click()
  })
  await act(async () => {
    row('b.ts').click()
  })
  expect(asked).toEqual([
    { op: 'stage', paths: ['src/b.ts'] },
    { op: 'unstage', paths: ['src/a.ts'] },
  ])
  expect(opened).toEqual(['src/b.ts'])
  expect(reads()).toBeGreaterThan(before)
})

test('the commit button commits what the message says; off with nothing to commit', async () => {
  const asked: boolean[] = []
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    createRoot(node).render(
      <CommitBox
        state={STATE}
        message="Add a"
        write={() => undefined}
        commit={(amend) => asked.push(amend)}
        busy={null}
      />,
    )
  })
  await act(async () => {
    button(node, 'Commit').click()
  })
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

test('a failed operation shows its title, line and hint until dismissed', async () => {
  const failed: Failure = {
    title: 'Push rejected',
    line: 'error: failed to push',
    output: 'error: failed to push',
    hint: 'Pull first, then push.',
  }
  const { git } = port([{ ...STATE, ahead: 0, upstream: null }], [failed])
  const { node } = await draw(git)
  await act(async () => {
    button(node, 'Publish').click()
  })
  const alert = node.querySelector('[role="alert"]')
  expect(alert?.textContent).toContain('Push rejected')
  expect(alert?.textContent).toContain('Pull first, then push.')
  await act(async () => {
    button(node, 'Dismiss').click()
  })
  expect(node.querySelector('[role="alert"]')).toBeNull()
})

test('outside a repository it offers to initialize one; a tick reads again', async () => {
  const bare = { ...STATE, repo: 'none' as const, staged: [], changes: [] }
  const { git, asked, reads } = port([bare])
  const { node, render } = await draw(git)
  expect(node.textContent).toContain('No Git repository')
  await act(async () => {
    button(node, 'Initialize Repository').click()
  })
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
