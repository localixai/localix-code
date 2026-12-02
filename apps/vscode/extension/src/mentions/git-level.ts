/**
 * The `@` list's Git levels: the repositories when there are several (one repository goes
 * straight to its menu), a repository's menu (`git-rows.ts`), its last 50 commits (typed text
 * filters subject and hash) and its changed files. The crumbs name each step: Git › shop ›
 * Commits.
 */
import type { Crumb } from '@localix-code/contracts'

import type { RepoSummary } from '../context/git.ts'
import { relativePath } from '../workspace-path.ts'
import { fileRow } from './context-rows.ts'
import { commitRow, gitMenuRows, repoName, repoRows } from './git-rows.ts'
import type { Levels, MentionSources } from './level-types.ts'
import { filterLevel } from './rank-suggestions.ts'
import { encodeScope } from './scope.ts'
import { repositoriesIn } from './top-level.ts'

const MAX_COMMITS = 50

/** Git, then the repository when there are several. */
async function repoCrumbs(sources: MentionSources, folder: string): Promise<Crumb[]> {
  const git: Crumb = { scope: encodeScope({ level: 'git' }), label: 'Git' }
  const several = (await repositoriesIn(sources)).length > 1
  return several
    ? [git, { scope: encodeScope({ level: 'repo', folder }), label: repoName(folder) }]
    : [git]
}

async function repoOf(sources: MentionSources, folder: string): Promise<RepoSummary | null> {
  return (await repositoriesIn(sources)).find((repo) => repo.folder === folder) ?? null
}

export const gitLevels: Pick<Levels, 'git' | 'repo' | 'commits' | 'changed'> = {
  git: async ({ text, sources }) => {
    const repos = await repositoriesIn(sources)
    const crumbs: Crumb[] = [{ scope: encodeScope({ level: 'git' }), label: 'Git' }]
    const only = repos.length === 1 ? repos[0] : undefined
    const rows = only === undefined ? repoRows(repos) : gitMenuRows(only)
    return { results: filterLevel(text, rows), crumbs, partial: false }
  },
  repo: async ({ scope, text, sources }) => {
    const repo = await repoOf(sources, scope.folder)
    const rows = repo === null ? [] : gitMenuRows(repo)
    return {
      results: filterLevel(text, rows),
      crumbs: await repoCrumbs(sources, scope.folder),
      partial: false,
    }
  },
  commits: async ({ scope, text, sources }) => {
    const now = Date.now()
    const commits = await sources.git.commits(scope.folder, MAX_COMMITS)
    const rows = commits.map((commit) => commitRow(scope.folder, commit, now))
    const crumbs = [
      ...(await repoCrumbs(sources, scope.folder)),
      { scope: encodeScope(scope), label: 'Commits' },
    ]
    return { results: filterLevel(text, rows), crumbs, partial: false }
  },
  changed: async ({ scope, text, sources }) => {
    const files = await sources.git.changedFiles(scope.folder)
    const rows = files.map((path) => fileRow(path, relativePath(path), 'files'))
    const crumbs = [
      ...(await repoCrumbs(sources, scope.folder)),
      { scope: encodeScope(scope), label: 'Changed files' },
    ]
    return { results: filterLevel(text, rows), crumbs, partial: false }
  },
}
