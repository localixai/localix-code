//! The pills over the composer: the project's branch and its uncommitted changes, read from what
//! the window tells (`sources.git`), and what the branch menu does.
import { expect, test } from 'bun:test'
import { branchMenu, pillsOf, readGit, type GitOp, type MenuItem } from './git-pills'

/** A menu entry as this test reads it: its words, whether it is checked, what it does. */
interface Seen {
  readonly label?: string
  readonly marked?: boolean
  readonly run?: () => unknown
  readonly line?: true
}
const seen = (entry: MenuItem): Seen => entry
const sure = <T>(value: T | null | undefined, what: string): T => {
  if (value === null || value === undefined) throw new Error(`no ${what}`)
  return value
}

const git = { branch: 'main', head: '0123abc', branches: ['main', 'fix-tree'], added: 120, removed: 34 }

test('the window\'s Git is read whole, and none where the folder is no repository', () => {
  expect(readGit(null)).toBeNull()
  expect(readGit({ branch: 7, head: null, branches: [3, 'x'], added: 'a' }))
    .toEqual({ branch: null, head: '', branches: ['x'], added: null, removed: null })
  expect(readGit(git)).toEqual(git)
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
