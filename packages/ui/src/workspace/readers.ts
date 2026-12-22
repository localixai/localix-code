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

const NO_REPOSITORY: GitStatusView = { repository: false, branch: null, files: [] }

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

/** The project's Git, read again each time `when` changes; none until its first answer, whatever
 *  the project before it had, and never asked with no readers. */
export function useGitStatus(readers: WorkspaceReaders | null, when: unknown): GitStatusView {
  const [read, setRead] = useState<{
    readonly of: WorkspaceReaders
    readonly git: GitStatusView
  } | null>(null)
  useEffect(() => {
    if (readers === null) return undefined
    let live = true
    void readers.status().then((next) => {
      if (live) setRead({ of: readers, git: next })
    })
    return () => {
      live = false
    }
  }, [readers, when])
  return read !== null && read.of === readers ? read.git : NO_REPOSITORY
}
