//! The pills over the composer: the project's branch and its uncommitted changes, read from what
//! the host tells (`sources.git`), and what pressing each does.
import { expect, test } from 'bun:test'
import { branchMenu, pillsOf, readGit, type GitOp } from './git-pills'
import type { MenuItem } from './menu-item'
import { readSources } from './sources'
import { page } from './test-page'
import { sure } from '../test-page'

/** A menu entry as this test reads it: its words, whether it is checked, what it does. */
interface Seen {
  readonly label?: string
  readonly marked?: boolean
  readonly run?: () => unknown
  readonly line?: true
  readonly head?: string
}
const seen = (entry: MenuItem): Seen => entry
/** The last thing the page asked of the window. */
const last = (actions: readonly string[]) => sure(actions.at(-1), 'an action')

const git = { branch: 'main', head: '0123abc', branches: ['main', 'fix-tree'], added: 120, removed: 34 }

test('the host\'s Git is read whole, and none where the folder is no repository', () => {
  expect(readGit(null)).toBeNull()
  expect(readGit({ branch: 7, head: null, branches: [3, 'x'], added: 'a' }))
    .toEqual({ branch: null, head: '', branches: ['x'], added: null, removed: null })
  expect(readSources({ git }).git).toEqual(git)
  expect(readSources({}).git).toBeNull()
})

test('the branch pill names the branch, else the commit; the changes pill shows only with changes', () => {
  expect(pillsOf(readGit(git), 5)).toEqual({
    branch: { label: 'main', tip: 'Branch main: switch branches' },
    changes: { count: 5, added: 120, removed: 34, tip: '5 changed files, 120 lines added, 34 removed: show them in Git' },
  })
  const detached = sure(pillsOf(readGit({ ...git, branch: null, added: null, removed: null }), 1), 'the pills')
  expect(detached.branch).toEqual({ label: '0123abc', tip: 'Detached at 0123abc: switch branches' })
  expect(detached.changes).toEqual({ count: 1, added: null, removed: null, tip: '1 changed file: show it in Git' })
  expect(pillsOf(readGit(git), 0)?.changes).toBeNull()
  expect(pillsOf(null, 3)).toBeNull()
})

test('the branch menu lists the branches, the current checked, then New Branch', () => {
  const asked: GitOp[] = []
  const items = branchMenu(sure(readGit(git), 'the Git'), (op) => asked.push(op)).map(seen)
  const item = (at: number) => sure(items[at], `item ${at}`)
  expect(items.map((item) => item.label ?? '—')).toEqual(['main', 'fix-tree', '—', 'New Branch…'])
  expect(item(0).marked).toBe(true)
  item(0).run?.()
  item(1).run?.()
  item(3).run?.()
  expect(asked).toEqual([{ op: 'checkout', branch: 'fix-tree' }, { op: 'new-branch' }])
})

test('over the composer, the pills open the branch menu and the changes in Git', async () => {
  await page(async ({ window, document, actions, flush, select }) => {
    expect(document.querySelector('.pills')).toBeNull()
    window.A('sources', { changes: { count: 5, folder: 'app' }, terminal: null, commits: [], git })
    await flush()
    const buttons = select('.pills').querySelectorAll('button')
    const branch = sure(buttons[0], 'the branch pill')
    const changes = sure(buttons[1], 'the changes pill')
    expect(select('.pills').nextElementSibling?.id).toBe('surface')
    expect(branch.textContent).toBe('main')
    expect(branch.getAttribute('aria-haspopup')).toBe('menu')
    expect(changes.textContent).toBe('5+120−34')
    branch.click()
    expect(last(actions)).toMatch(/^m /)
    expect(last(actions)).toContain('"label":"fix-tree"')
    window.chosen(1)
    expect(JSON.parse(last(actions).slice(1))).toEqual({ llx: 'git', op: { op: 'checkout', branch: 'fix-tree' } })
    changes.click()
    expect(JSON.parse(last(actions).slice(1))).toEqual({ llx: 'show', what: 'git' })
  })
})
