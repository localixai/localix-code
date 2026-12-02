/**
 * The Git levels' rows, pure: the repositories when there are several, one repository's menu
 * (working changes, which also lead to the changed files; staged changes; the branch against its
 * base; the commits; the changed files), and a commit as a row (its subject, then the short
 * hash, the author and when).
 */
import { basename } from 'node:path'

import type { Suggestion } from '@localix-code/contracts'

import type { GitCommit } from '../context/git-api.ts'
import type { RepoSummary } from '../context/git.ts'
import { ago, plural } from './labels.ts'
import { encodeScope } from './scope.ts'

export function repoRows(repos: readonly RepoSummary[]): readonly Suggestion[] {
  return repos.map((repo) => ({
    ref: null,
    scope: encodeScope({ level: 'repo', folder: repo.folder }),
    label: repo.name,
    detail: plural(repo.working + repo.staged, 'change'),
    group: 'git',
    icon: 'git',
  }))
}

export function gitMenuRows(repo: RepoSummary): readonly Suggestion[] {
  const { folder } = repo
  const rows: Suggestion[] = [
    {
      ref: { kind: 'changes', folder, scope: 'working' },
      scope: encodeScope({ level: 'changed', folder }),
      label: 'Working changes',
      detail: plural(repo.working, 'file'),
      group: 'git',
      icon: 'changes',
    },
  ]
  if (repo.staged > 0) {
    rows.push({
      ref: { kind: 'changes', folder, scope: 'staged' },
      scope: null,
      label: 'Staged changes',
      detail: plural(repo.staged, 'file'),
      group: 'git',
      icon: 'changes',
    })
  }
  if (repo.base !== null) {
    const label = `Branch vs ${repo.base}`
    rows.push({
      ref: { kind: 'branch', folder, base: repo.base, label },
      scope: null,
      label,
      detail: 'commits and diff since the merge base',
      group: 'git',
      icon: 'branch',
    })
  }
  rows.push(
    {
      ref: null,
      scope: encodeScope({ level: 'commits', folder }),
      label: 'Commits',
      detail: 'the last 50',
      group: 'git',
      icon: 'commit',
    },
    {
      ref: null,
      scope: encodeScope({ level: 'changed', folder }),
      label: 'Changed files',
      detail: plural(repo.working, 'file'),
      group: 'git',
      icon: 'file',
    },
  )
  return rows
}

export function commitRow(folder: string, commit: GitCommit, now: number): Suggestion {
  const subject = commit.message.split('\n')[0] ?? ''
  const short = commit.hash.slice(0, 7)
  const when = commit.authorDate === undefined ? null : ago(commit.authorDate.getTime(), now)
  return {
    ref: { kind: 'commit', folder, hash: commit.hash, label: `${short} ${subject}` },
    scope: null,
    label: subject,
    detail: [short, commit.authorName, when]
      .filter((part): part is string => part !== undefined && part !== null && part.length > 0)
      .join(' · '),
    group: 'git',
    icon: 'commit',
  }
}

/** The repository's name for a crumb. */
export function repoName(folder: string): string {
  return basename(folder)
}
