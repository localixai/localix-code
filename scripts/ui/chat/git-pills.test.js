//! The pills over the composer: the project's branch and its uncommitted changes, read from what
//! the host tells (`sources.git`), and what pressing each does.
import { expect, test } from 'bun:test'
import { branchMenu, pillsOf, readGit } from './git-pills'
import { readSources } from './sources'
import { page } from './test-page'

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
  const detached = pillsOf(readGit({ ...git, branch: null, added: null, removed: null }), 1)
  expect(detached.branch).toEqual({ label: '0123abc', tip: 'Detached at 0123abc: switch branches' })
  expect(detached.changes).toEqual({ count: 1, added: null, removed: null, tip: '1 changed file: show it in Git' })
  expect(pillsOf(readGit(git), 0).changes).toBeNull()
  expect(pillsOf(null, 3)).toBeNull()
})

test('the branch menu lists the branches, the current checked, then New Branch', () => {
  const asked = []
  const items = branchMenu(readGit(git), (op) => asked.push(op))
  expect(items.map((item) => item.label ?? '—')).toEqual(['main', 'fix-tree', '—', 'New Branch…'])
  expect(items[0].marked).toBe(true)
  items[0].run()
  items[1].run()
  items[3].run()
  expect(asked).toEqual([{ op: 'checkout', branch: 'fix-tree' }, { op: 'new-branch' }])
})

test('over the composer, the pills open the branch menu and the changes in Git', async () => {
  await page(async ({ window, document, actions, flush, select }) => {
    expect(document.querySelector('.pills')).toBeNull()
    window.A('sources', { changes: { count: 5, folder: 'app' }, terminal: null, commits: [], git })
    await flush()
    const [branch, changes] = select('.pills').querySelectorAll('button')
    expect(select('.pills').nextElementSibling?.id).toBe('surface')
    expect(branch.textContent).toBe('main')
    expect(branch.getAttribute('aria-haspopup')).toBe('menu')
    expect(changes.textContent).toBe('5+120−34')
    branch.click()
    expect(actions.at(-1)).toMatch(/^m /)
    expect(actions.at(-1)).toContain('"label":"fix-tree"')
    window.chosen(1)
    expect(JSON.parse(actions.at(-1).slice(1))).toEqual({ llx: 'git', op: { op: 'checkout', branch: 'fix-tree' } })
    changes.click()
    expect(JSON.parse(actions.at(-1).slice(1))).toEqual({ llx: 'show', what: 'git' })
  })
})
