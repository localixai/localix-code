/**
 * The drawer's Files tab: the ui's tree (`FileTree`) over this project on the daemon, read through
 * the runtime's readers (`workspaceOf`). The drawer opens a file by its absolute path.
 */
import type { Request } from '@localix-code/runtime'
import { workspaceOf } from '@localix-code/runtime'
import { FileTree as Tree } from '@localix-code/ui'
import { useMemo } from 'react'

export interface FileTreeProps {
  readonly root: string
  readonly request: Request
  /** A file the person tapped, by its absolute path. */
  readonly pick: (path: string) => void
}

export function FileTree({ root, request, pick }: FileTreeProps) {
  const project = useMemo(() => workspaceOf(request, root), [request, root])
  const base = root.endsWith('/') ? root : `${root}/`
  return (
    <Tree list={project.list} changes={project.changes} pick={(path) => pick(`${base}${path}`)} />
  )
}
