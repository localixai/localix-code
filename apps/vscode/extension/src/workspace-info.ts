/**
 * The editor's settings and folders as the core's `settings` and `workspace` events take them,
 * read from narrow views of VS Code's objects so the mapping is tested without the editor.
 */
import { sep } from 'node:path'

import type { GitView, SettingsView, WorkspaceView } from '@localix-code/contracts'

import { stringList } from './settings/model-lists.ts'

export interface ConfigReader {
  get<T>(key: string, fallback: T): T
}

export interface FolderLike {
  readonly name: string
  readonly uri: { readonly scheme: string; readonly fsPath: string }
}

/** `recentModels` is kept by the host (`settings/model-lists.ts`), not in the settings. */
export function readSettings(config: ConfigReader, recentModels: readonly string[]): SettingsView {
  return {
    favoriteModels: stringList(config.get<unknown>('favoriteModels', [])),
    recentModels,
    enterSends: config.get('enterSends', true),
    showThoughts: config.get('showThoughts', false),
    implicitContext: config.get('implicitContext', true),
  }
}

export type Counts = Pick<WorkspaceView, 'problems' | 'changes' | 'git'>

export const NO_COUNTS: Counts = { problems: { errors: 0, warnings: 0 }, changes: 0, git: null }

/** A repository's HEAD as the editor's Git extension says it. */
export interface HeadLike {
  readonly name?: string
  readonly commit?: string
  readonly ahead?: number
  readonly behind?: number
}

/** The chips' Git of a repository's HEAD; null where there is no repository. The editor's Git
 *  does not count the lines its changes add and take away, so those are left unsaid. */
const count = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0

export function readGit(head: HeadLike | undefined | null): GitView | null {
  if (head === undefined || head === null) return null
  return {
    branch: head.name !== undefined && head.name !== '' ? head.name : null,
    head: (head.commit ?? '').slice(0, 7),
    ahead: count(head.ahead),
    behind: count(head.behind),
    added: null,
    removed: null,
  }
}

/** The local folders only: the daemon runs agents on this machine's files. */
export function readWorkspace(
  folders: readonly FolderLike[] | undefined,
  counts: Counts = NO_COUNTS,
): WorkspaceView {
  return {
    folders: (folders ?? [])
      .filter((folder) => folder.uri.scheme === 'file')
      .map((folder) => ({ name: folder.name, path: folder.uri.fsPath })),
    ...counts,
  }
}

/** Whether `path` is a root or inside one. */
function insideRoots(path: string, roots: readonly string[]): boolean {
  return roots.some(
    (root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep),
  )
}

/** Errors and warnings of the files inside the workspace's folders. */
export function countProblems(
  files: readonly { readonly path: string; readonly errors: number; readonly warnings: number }[],
  roots: readonly string[],
): WorkspaceView['problems'] {
  const inside = files.filter((file) => insideRoots(file.path, roots))
  return {
    errors: inside.reduce((sum, file) => sum + file.errors, 0),
    warnings: inside.reduce((sum, file) => sum + file.warnings, 0),
  }
}

/** Distinct changed paths over every repository (working tree, index, untracked). */
export function countChanges(repos: readonly (readonly string[])[]): number {
  return new Set(repos.flat()).size
}
