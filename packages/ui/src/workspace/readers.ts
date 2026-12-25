/**
 * What a workspace reads of its project, given by the page: the runtime's `workspaceOf` over
 * localixd answers it, and a test gives a stand-in. The ui draws; it never asks localixd itself.
 */
import type { FilesPort } from '../files/files-port.ts'
import type { DiffFile, SessionRow } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import type { FileTreeReaders } from '../files/tree-folders.ts'
import type { ProjectChange, ProjectMoves } from '../files/project-moves.ts'
import { ANYTHING, moved, STILL } from '../files/project-moves.ts'
import type { GitFile } from '../files/shapes.ts'
import type { GitPort } from '../git/git-panel.tsx'
import { inFolders } from '../lib/paths.ts'

export interface GitStatusView {
  readonly repository: boolean
  readonly branch: string | null
  readonly files: readonly GitFile[]
}

const NO_REPOSITORY: GitStatusView = { repository: false, branch: null, files: [] }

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

/**
 * What moved in the project at `folder`, for what is read again on it: each change its host tells,
 * and, should its watch have been lost, the end of a turn of a chat there. A chat of another
 * project moves nothing here.
 */
export function useProjectMoves(
  readers: WorkspaceReaders,
  sessions: readonly Pick<SessionRow, 'id' | 'cwd' | 'turn'>[],
  folder: string,
): ProjectMoves {
  const [moves, setMoves] = useState(STILL)
  useEffect(() => readers.watch((change) => setMoves((now) => moved(now, change))), [readers])
  const working = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const here = sessions.filter((row) => inFolders(row.cwd, [folder]))
    const ended = here.some((row) => row.turn === 'idle' && working.current.has(row.id))
    working.current = new Set(here.filter((row) => row.turn !== 'idle').map((row) => row.id))
    if (ended) setMoves((now) => moved(now, ANYTHING))
  }, [sessions, folder])
  return moves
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
