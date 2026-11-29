/**
 * The repositories of the editor's built-in git extension (`git-api.ts`) as this extension uses
 * them: their folders and counts, a changes chip's diff, and for the `@` list's Git level each
 * repository's base branch, GitHub remote, last commits and changed files. A commit's and a
 * branch's text for a chip are `git-history.ts`'s.
 */
import { basename } from 'node:path'

import type { Log } from '../daemon/daemon-process.ts'
import type { GitCommit, GitRepository } from './git-api.ts'
import { gitApi } from './git-api.ts'
import { baseBranch, githubRepo } from './git-refs.ts'
import { branchText, capText, commitText, MAX_HISTORY_BYTES } from './git-history.ts'

export interface RepoSummary {
  readonly folder: string
  readonly name: string
  readonly working: number
  readonly staged: number
  /** The branch the current one is compared with (`origin/main`…); null when none is known. */
  readonly base: string | null
  /** `owner/name` when a remote is on github.com. */
  readonly github: string | null
}

function summary(repo: GitRepository): RepoSummary {
  const head = repo.state.HEAD?.name ?? null
  const base = baseBranch(
    (repo.state.refs ?? []).flatMap((ref) => (ref.name === undefined ? [] : [ref.name])),
  )
  return {
    folder: repo.rootUri.fsPath,
    name: basename(repo.rootUri.fsPath),
    working: repo.state.workingTreeChanges.length + (repo.state.untrackedChanges?.length ?? 0),
    staged: repo.state.indexChanges.length,
    base: base === null || base === head || base.endsWith(`/${head ?? ''}`) ? null : base,
    github: githubRepo(repo.state.remotes ?? []),
  }
}

export class Git {
  constructor(private readonly log: Log) {}

  async repositories(): Promise<readonly RepoSummary[]> {
    const api = await gitApi(this.log)
    return (api?.repositories ?? []).map(summary)
  }

  /** The repository's diff at `folder`, staged or not; null without git or that repository. */
  async diff(folder: string, staged: boolean): Promise<string | null> {
    const repo = await this.repo(folder)
    return repo === null ? null : capText(await repo.diff(staged), MAX_HISTORY_BYTES, 'diff')
  }

  /** The last commits, newest first; empty when this editor's git cannot list them. */
  async commits(folder: string, max: number): Promise<readonly GitCommit[]> {
    const repo = await this.repo(folder)
    return repo?.log === undefined ? [] : repo.log({ maxEntries: max })
  }

  /** The files changed in the working tree, untracked included. */
  async changedFiles(folder: string): Promise<readonly string[]> {
    const repo = await this.repo(folder)
    if (repo === null) return []
    const { workingTreeChanges, untrackedChanges = [] } = repo.state
    return [
      ...new Set([...workingTreeChanges, ...untrackedChanges].map((change) => change.uri.fsPath)),
    ]
  }

  async commitText(folder: string, hash: string): Promise<string | null> {
    const repo = await this.repo(folder)
    return repo === null ? null : commitText(repo, hash)
  }

  async branchText(folder: string, base: string): Promise<string | null> {
    const repo = await this.repo(folder)
    return repo === null ? null : branchText(repo, base)
  }

  private async repo(folder: string): Promise<GitRepository | null> {
    const api = await gitApi(this.log)
    return api?.repositories.find((candidate) => candidate.rootUri.fsPath === folder) ?? null
  }
}
