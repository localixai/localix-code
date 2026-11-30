//! The pills over the composer, pure: the project's branch and its uncommitted changes, as the
//! host tells them (`sources.git`: the branch, else HEAD's commit; the local branches, newest
//! first; the lines added and taken away, when all were counted). The branch pill opens the
//! window's menu of branches (a switch, or a new one, done as the side's Git view does it); the
//! changes pill shows them in the side's Git, where each file opens its comparison.

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const lines = (count) => Number.isFinite(count) && count >= 0 ? Math.floor(count) : null

/** What the host told of the project's Git, each part checked; none where it is no repository. */
export function readGit(git) {
  if (!git || typeof git !== 'object') return null
  return {
    branch: typeof git.branch === 'string' && git.branch ? git.branch : null,
    head: typeof git.head === 'string' ? git.head : '',
    branches: Array.isArray(git.branches) ? git.branches.filter((name) => typeof name === 'string' && name) : [],
    added: typeof git.added === 'number' ? lines(git.added) : null,
    removed: typeof git.removed === 'number' ? lines(git.removed) : null,
  }
}

/** The two pills' faces: the branch's (its name, else the commit) and the changes' (none when
 *  nothing changed); none at all where the folder is no repository. */
export function pillsOf(git, count) {
  if (!git) return null
  const label = git.branch ?? git.head ?? ''
  const where = git.branch ? `Branch ${git.branch}` : `Detached at ${git.head}`
  const counted = git.added !== null && git.removed !== null
    ? `, ${plural(git.added, 'line')} added, ${git.removed} removed` : ''
  return {
    branch: { label, tip: `${where}: switch branches` },
    changes: count > 0 ? {
      count, added: git.added, removed: git.removed,
      tip: `${plural(count, 'changed file')}${counted}: show ${count === 1 ? 'it' : 'them'} in Git`,
    } : null,
  }
}

/** The branch pill's menu: each branch, the current one checked; then New Branch, which asks
 *  its name in the window's dialog. `act` does an operation in the side's words. */
export function branchMenu(git, act) {
  const branches = git.branches.map((name) => ({
    label: name, marked: name === git.branch,
    run: () => { if (name !== git.branch) act({ op: 'checkout', branch: name }) },
  }))
  return [...branches, branches.length ? { line: true } : null,
    { label: 'New Branch…', run: () => act({ op: 'new-branch' }) }].filter(Boolean)
}
