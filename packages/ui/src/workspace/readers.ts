/**
 * What a workspace reads of its project, given by the page: the runtime's `workspaceOf` over
 * localixd answers it, and a test gives a stand-in. The ui draws; it never asks localixd itself.
 */
import type { FilesPort } from '../files/files-port.ts'
import type { DiffFile } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import type { FileTreeReaders } from '../files/file-tree.tsx'
import type { GitFile } from '../files/shapes.ts'
import type { GitPort } from '../git/git-panel.tsx'

export interface GitStatusView {
  readonly repository: boolean
  readonly branch: string | null
  readonly files: readonly GitFile[]
}

export const NO_REPOSITORY: GitStatusView = { repository: false, branch: null, files: [] }

/** What changed in the project, as the host heard it: its folders (none: anything) and its Git. */
export interface ProjectChange {
  readonly dirs: readonly string[] | null
  readonly git: boolean
}

export interface WorkspaceReaders extends FileTreeReaders {
  /** The project's Git: its state and its operations, for the Git panel. */
  readonly git: GitPort
  /** The project's files: opened, saved, made, named, thrown away, found. */
  readonly files: FilesPort
  /** Hears each change the project tells; returns how to stop. */
  readonly watch: (listener: (change: ProjectChange) => void) => () => void
  /** The project's Git; outside a repository, or when it cannot be read, none. */
  readonly status: () => Promise<GitStatusView>
  /** A changed file's diff from the work tree, or null when Git has none. */
  readonly diff: (path: string) => Promise<DiffFile | null>
}

/** A count of the changes the project told, for what reads again on each. */
export function useProjectTick(readers: WorkspaceReaders): number {
  const [tick, setTick] = useState(0)
  useEffect(() => readers.watch(() => setTick((at) => at + 1)), [readers])
  return tick
}

/** The project's Git, read again each time `when` changes. */
export function useGitStatus(readers: WorkspaceReaders, when: unknown): GitStatusView {
  const [git, setGit] = useState<GitStatusView>(NO_REPOSITORY)
  useEffect(() => {
    let live = true
    void readers.status().then((next) => {
      if (live) setGit(next)
    })
    return () => {
      live = false
    }
  }, [readers, when])
  return git
}
