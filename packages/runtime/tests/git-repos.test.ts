/**
 * A project whose folder holds several repositories: the Git view shows one (the person's pick,
 * else the project's own, else the first with changes), lists the others with their branch and
 * changes, and runs each operation in the one shown; the tree marks the changes of all at their
 * paths in the project; a file's diff is asked of the repository that holds it.
 */
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { projectGit, shownOf, where } from '../src/git/repos.ts'
import { workspaceOf } from '../src/workspace.ts'

const ROOT = '/work/shop'

/** A daemon whose project holds `repos`, each with `changed` files, answering every Git call. */
function daemon(repos: readonly string[], changed: Readonly<Record<string, readonly string[]>>) {
  const asked: [string, Record<string, unknown>][] = []
  const request = standIn(async (method, params) => {
    const given = params as Record<string, unknown>
    asked.push([method, given])
    const root = String(given['root'])
    const folder = root === ROOT ? '' : root.slice(ROOT.length + 1)
    if (method === '_ai.localix/git/repositories') return { repositories: repos, truncated: false }
    if (method === '_ai.localix/git/status') {
      const files = (changed[folder] ?? []).map((path) => ({
        path,
        index: 'unmodified',
        worktree: 'modified',
      }))
      return { repository: true, branch: `${folder || 'root'}-main`, truncated: false, files }
    }
    if (method === '_ai.localix/git/diff') return { diff: '' }
    return {}
  })
  return { request, asked }
}

const repo = (folder: string, changes: number) => ({
  folder,
  name: folder,
  branch: null,
  changes,
})

describe('which repository is shown', () => {
  test("the pick, else the project's own, else the first with changes, else the first", () => {
    expect(shownOf([repo('', 0), repo('api', 2)], 'api')).toBe('api')
    expect(shownOf([repo('', 0), repo('api', 2)], 'gone')).toBe('')
    expect(shownOf([repo('api', 0), repo('web', 3)], null)).toBe('web')
    expect(shownOf([repo('api', 0), repo('web', 0)], null)).toBe('api')
  })

  test('a path belongs to the deepest repository that holds it', () => {
    const folders = ['', 'api', 'api/vendor/lib']
    expect(where(folders, 'api/vendor/lib/x.rs')).toEqual({
      folder: 'api/vendor/lib',
      path: 'x.rs',
    })
    expect(where(folders, 'api/src/a.ts')).toEqual({ folder: 'api', path: 'src/a.ts' })
    expect(where(folders, 'apis/a.ts')).toEqual({ folder: '', path: 'apis/a.ts' })
    expect(where([], 'a.ts')).toEqual({ folder: '', path: 'a.ts' })
  })
})

describe('a project of several repositories', () => {
  test('a read names each with its branch and changes, and shows one', async () => {
    const { request } = daemon(['api', 'web'], { web: ['index.ts'] })
    const state = await projectGit(request, ROOT).read(1)
    expect(state?.repos).toEqual([
      { folder: 'api', name: 'api', branch: 'api-main', changes: 0 },
      { folder: 'web', name: 'web', branch: 'web-main', changes: 1 },
    ])
    expect(state?.at).toBe('web')
    expect(state?.branch).toBe('web-main')
  })

  test('a pick is shown from the next read on, and its operations go to it', async () => {
    const { request, asked } = daemon(['', 'api'], {})
    const git = projectGit(request, ROOT)
    expect((await git.read(1))?.at).toBeUndefined()
    git.pick('api')
    expect((await git.read(2))?.at).toBe('api')
    await git.run({ op: 'stage-all' })
    expect(asked.at(-1)).toEqual(['_ai.localix/git/stage', { root: `${ROOT}/api`, all: true }])
  })

  test('one repository below the project is shown with no picker', async () => {
    const { request } = daemon(['api'], {})
    const state = await projectGit(request, ROOT).read(1)
    expect(state?.repos).toBeUndefined()
    expect(state?.at).toBe('api')
  })

  test('the tree marks the changes of every repository at their paths in the project', async () => {
    const { request } = daemon(['', 'api'], { '': ['README.md'], api: ['src/a.ts'] })
    const changes = await workspaceOf(request, ROOT).changes()
    expect(changes.map((file) => file.path)).toEqual(['README.md', 'api/src/a.ts'])
  })

  test("a file's diff is asked of the repository that holds it", async () => {
    const { request, asked } = daemon(['', 'api'], {})
    await workspaceOf(request, ROOT).diff('api/src/a.ts')
    expect(asked.at(-1)).toEqual([
      '_ai.localix/git/diff',
      { root: `${ROOT}/api`, path: 'src/a.ts', staged: false },
    ])
  })
})

/** A project's watch a test fires by hand. */
function watch() {
  const heard: ((note: { root: string; dirs: string[] | null; git: boolean }) => void)[] = []
  const project = {
    onChanged: (listener: (typeof heard)[number]) => {
      heard.push(listener)
      return () => undefined
    },
    onReached: () => () => undefined,
  }
  const fire = (dirs: string[] | null, git = false) => {
    for (const listener of heard) listener({ root: ROOT, dirs, git })
  }
  return { project: project as never, fire }
}

describe('a watched project of several repositories, at a change', () => {
  test('one saved file asks its own repositories once, not every repository three times', async () => {
    const repos = ['', 'api', 'web', 'docs', 'ops']
    const { request, asked } = daemon(repos, { api: ['a.ts'] })
    const { project, fire } = watch()
    const workspace = workspaceOf(request, ROOT, project)
    const stop = workspace.watch(() => undefined)
    // What the window's readers ask at a change: the status bar, the tree's marks, the Git view.
    const readers = () =>
      Promise.all([workspace.status(), workspace.changes(), workspace.git.read(1)])
    await readers()
    asked.length = 0
    fire(['api/src'])
    await readers()
    const statuses = asked.filter(([method]) => method === '_ai.localix/git/status')
    // The repository the file is in and the project's own, each once: every reader asks the
    // status alike (with its lines counted), so the Git view's read of the one it shows is the
    // same call as the status bar's.
    expect(statuses.every(([, params]) => params['counts'] === true)).toBe(true)
    const roots = statuses.map(([, params]) => String(params['root']))
    expect(roots.toSorted((a, b) => a.localeCompare(b))).toEqual([ROOT, `${ROOT}/api`])
    expect(asked.filter(([method]) => method === '_ai.localix/git/repositories')).toEqual([])
    stop()
  })
})
