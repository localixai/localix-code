/**
 * A task's links between the daemon's words and the page's (`WorkResource`, `TaskLink`): a file
 * or folder under the root, a Git branch (its repository's folder, or the root's own), a
 * terminal. A link of a kind this client does not know is left out of the view; the daemon keeps
 * it, and since a change sends only the links it adds or takes off, it is never lost.
 */
import type { WorkResource } from '@localix-ai/localixd-sdk'
import { isKnownWorkEntryResource } from '@localix-ai/localixd-sdk'
import type { TaskLink } from '@localix-code/contracts'

import type { Obj } from '../wire.ts'
import { knownTag, str } from '../wire.ts'

type Kind = TaskLink['kind']

const READ: { readonly [K in Kind]: (entry: Obj) => TaskLink | null } = {
  file: (entry) => {
    const path = str(entry, 'path')
    return path === null ? null : { kind: 'file', path }
  },
  gitBranch: (entry) => {
    const branch = str(entry, 'branch')
    return branch === null ? null : { kind: 'gitBranch', repo: str(entry, 'repoPath'), branch }
  },
  terminal: (entry) => {
    const terminal = str(entry, 'terminalId')
    return terminal === null ? null : { kind: 'terminal', terminal }
  },
}

const WRITE: {
  readonly [K in Kind]: (link: Extract<TaskLink, { kind: K }>) => WorkResource
} = {
  file: (link) => ({ kind: 'file', path: link.path }),
  gitBranch: (link) =>
    link.repo === null
      ? { kind: 'gitBranch', branch: link.branch }
      : { kind: 'gitBranch', repoPath: link.repo, branch: link.branch },
  terminal: (link) => ({ kind: 'terminal', terminalId: link.terminal }),
}

/** The links of a task as the daemon listed them, the unknown ones left out. */
export function linksOf(entries: readonly Obj[]): readonly TaskLink[] {
  return entries.flatMap((entry) => {
    const kind = knownTag(entry, isKnownWorkEntryResource, (known) => known.kind)
    const link = kind ? READ[kind](entry) : null
    return link === null ? [] : [link]
  })
}

/** A link as the daemon takes it. */
export function resourceOf(link: TaskLink): WorkResource {
  const write = WRITE[link.kind] as (link: TaskLink) => WorkResource
  return write(link)
}
