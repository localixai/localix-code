//! The project's Git as the window tells it, each part checked, and the branch chip's menu.
import { describe, expect, test } from 'bun:test'
import { branchMenu, readGit, type GitOp } from './branches'

describe('the window\'s Git', () => {
  test('a branch with what is to push and pull, its branches and the lines changed', () => {
    expect(readGit({ branch: 'main', head: '0123abc', ahead: 2, behind: 1, branches: ['main', '', 3, 'fix'],
      added: 120, removed: 34 })).toEqual({
      view: { branch: 'main', head: '0123abc', ahead: 2, behind: 1, added: 120, removed: 34 },
      branches: ['main', 'fix'],
    })
  })

  test('detached, uncounted, and no repository', () => {
    expect(readGit({ branch: null, head: '0123abc', added: null })?.view).toEqual(
      { branch: null, head: '0123abc', ahead: 0, behind: 0, added: null, removed: null })
    expect(readGit(null)).toBeNull()
    expect(readGit([])).toBeNull()
  })

  test('the menu: each branch, the current one checked and not switched to, then New Branch…', () => {
    const git = readGit({ branch: 'main', head: 'a', branches: ['main', 'fix'] })
    if (!git) throw new Error('git')
    const done: GitOp[] = []
    const menu = branchMenu(git, (op) => done.push(op))
    expect(menu.map((entry) => ('label' in entry ? `${entry.label}${entry.marked ? ' ✓' : ''}` : '—')))
      .toEqual(['main ✓', 'fix', '—', 'New Branch…'])
    for (const entry of menu) if ('run' in entry) entry.run()
    expect(done).toEqual([{ op: 'checkout', branch: 'fix' }, { op: 'new-branch' }])
  })
})
