/**
 * The workspace's Git as this extension reads it: always through localixd's git methods, never
 * the editor's git extension. The repositories under the workspace folders with their counts,
 * base branch and GitHub remote (the `@` list's Git level, the commit message's repository), a
 * repository's changes as a patch, its last commits and changed files, a commit's and a branch's
 * text for a chip, and the chips' branch and counts over the composer.
 */
import { basename, join } from 'node:path'

import type { GitView } from '@localix-code/contracts'
import { gitViewOf } from '@localix-code/contracts'
import type { MentionCommit, MentionRepo, Request } from '@localix-code/runtime'
import type { GitStatusResult } from '@localix-ai/localixd-sdk'

import { capText, MAX_HISTORY_BYTES } from '../context/cap-text.ts'
import { githubOf } from '../context/git-refs.ts'

/** A repository as the `@` rows say it, with its GitHub remote. */
export interface RepoSummary extends MentionRepo {
  /** `owner/name` when its remote is on github.com. */
  readonly github: string | null
}

/** The chips' counts of the workspace: files changed and the first repository's Git. */
export interface GitCounts {
  readonly changes: number
  readonly git: GitView | null
}

/** Local branches a repository with no remote is compared with, in order. */
const LOCAL_BASES = ['main', 'master']

const UNCHANGED = 'unmodified'

/** A file the work tree changed, untracked included (not what is only staged). */
const isWorking = (file: GitStatusResult['files'][number]): boolean =>
  file.worktree !== UNCHANGED && file.worktree !== 'ignored'

const isStaged = (file: GitStatusResult['files'][number]): boolean =>
  file.index !== UNCHANGED && file.index !== 'untracked' && file.index !== 'ignored'

/** A patch and the untracked files it leaves out, as a chip attaches them. */
function patchText(answer: { readonly patch: string; readonly untracked: readonly string[] }) {
  const untracked = answer.untracked.map((path) => `Untracked: ${path}`)
  return [answer.patch.trimEnd(), ...untracked].filter((part) => part !== '').join('\n')
}

export class ProjectGit {
  constructor(
    private readonly request: Request,
    private readonly folders: () => readonly string[],
  ) {}

  /** Every repository under the workspace folders, each once, by its folder. */
  async folderList(): Promise<readonly string[]> {
    const found = await Promise.all(
      this.folders().map(async (root) => {
        const listed = await this.request('_ai.localix/git/repositories', { root })
        return listed.repositories.map((folder) => (folder === '' ? root : join(root, folder)))
      }),
    )
    return [...new Set(found.flat())]
  }

  async repositories(): Promise<readonly RepoSummary[]> {
    const folders = await this.folderList()
    return Promise.all(folders.map((folder) => this.summary(folder)))
  }

  /** The repository's changes as one patch, staged or not, with untracked files named. */
  async diff(folder: string, staged: boolean): Promise<string | null> {
    const answer = await this.request('_ai.localix/git/patch', { root: folder, staged })
    return capText(patchText(answer), MAX_HISTORY_BYTES, 'diff')
  }

  /** The last commits, newest first. */
  async commits(folder: string, max: number): Promise<readonly MentionCommit[]> {
    const log = await this.request('_ai.localix/git/log', { root: folder, limit: max })
    return log.commits.map((commit) => {
      const date = new Date(commit.date)
      return {
        hash: commit.hash,
        message: commit.subject,
        authorName: commit.author,
        ...(Number.isNaN(date.getTime()) ? {} : { authorDate: date }),
      }
    })
  }

  /** The files changed in the work tree, untracked included, by absolute path. */
  async changedFiles(folder: string): Promise<readonly string[]> {
    const status = await this.request('_ai.localix/git/status', { root: folder })
    return status.files.filter(isWorking).map((file) => join(folder, file.path))
  }

  /** One commit as git shows it, with its diff. */
  async commitText(folder: string, hash: string): Promise<string | null> {
    const shown = await this.request('_ai.localix/git/show', { root: folder, commit: hash })
    return capText(shown.text.trimEnd(), MAX_HISTORY_BYTES, 'commit')
  }

  /** The head's commits since it left `base`, as one patch. */
  async branchText(folder: string, base: string): Promise<string | null> {
    const answer = await this.request('_ai.localix/git/patch', { root: folder, base })
    return capText(patchText(answer), MAX_HISTORY_BYTES, 'branch')
  }

  /** The chips' counts: distinct changed files across the repositories, the first one's Git. */
  async counts(): Promise<GitCounts> {
    const folders = await this.folderList()
    const statuses = await Promise.all(
      folders.map((root) => this.request('_ai.localix/git/status', { root })),
    )
    const changed = new Set(
      statuses.flatMap((status, at) =>
        status.files
          .filter((file) => isWorking(file) || isStaged(file))
          .map((file) => join(folders[at] ?? '', file.path)),
      ),
    )
    const first = statuses[0]
    const git =
      first === undefined || !first.repository
        ? null
        : gitViewOf({
            branch: first.branch,
            head: (first.head ?? '').slice(0, 7),
            ahead: first.ahead,
            behind: first.behind,
          })
    return { changes: changed.size, git }
  }

  private async summary(folder: string): Promise<RepoSummary> {
    const status = await this.request('_ai.localix/git/status', { root: folder })
    const head = status.branch ?? null
    const base = status.defaultBranch ?? (await this.localBase(folder, head))
    return {
      folder,
      name: basename(folder),
      working: status.files.filter(isWorking).length,
      staged: status.files.filter(isStaged).length,
      base: base === null || base === head || base.endsWith(`/${head ?? ''}`) ? null : base,
      github: status.remoteUrl === undefined ? null : githubOf(status.remoteUrl),
    }
  }

  /** With no remote's default: a local `main` or `master` other than the head. */
  private async localBase(folder: string, head: string | null): Promise<string | null> {
    const { branches } = await this.request('_ai.localix/git/branches', { root: folder })
    const names = new Set(branches.map((branch) => branch.name))
    return LOCAL_BASES.find((name) => names.has(name) && name !== head) ?? null
  }
}
