/**
 * The editor's built-in git extension, through its public API (version 1): the narrow part of a
 * repository this extension reads (state, diff, log, merge base, diffs between refs, a commit).
 * The API is another extension's export, so it is checked for the members used before use; a
 * method an older editor lacks is optional and its feature left out.
 */
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'

/** A file a change touches; `uri` is where it is now. */
interface GitChange {
  readonly uri: { readonly fsPath: string }
}

export interface GitCommit {
  readonly hash: string
  readonly message: string
  readonly parents: readonly string[]
  readonly authorName?: string
  readonly authorDate?: Date
}

export interface GitRepository {
  readonly rootUri: { readonly fsPath: string }
  readonly state: {
    readonly HEAD?: {
      readonly name?: string
      readonly commit?: string
      readonly ahead?: number
      readonly behind?: number
    }
    readonly refs?: readonly { readonly name?: string }[]
    readonly remotes?: readonly {
      readonly name: string
      readonly fetchUrl?: string
      readonly pushUrl?: string
    }[]
    readonly workingTreeChanges: readonly GitChange[]
    readonly indexChanges: readonly GitChange[]
    readonly untrackedChanges?: readonly GitChange[]
    /** Fires when any of the state above changes. */
    readonly onDidChange?: vscode.Event<void>
  }
  diff(cached?: boolean): Promise<string>
  /** The commit box of this repository in the Source Control view. */
  readonly inputBox: { value: string }
  log?(options: { readonly maxEntries?: number; readonly range?: string }): Promise<GitCommit[]>
  getMergeBase?(ref1: string, ref2: string): Promise<string | undefined>
  /** Without a path the files changed; with one, that file's patch. */
  diffBetween?(ref1: string, ref2: string, path?: string): Promise<unknown>
  getCommit?(ref: string): Promise<GitCommit>
}

export interface GitApi {
  readonly repositories: readonly GitRepository[]
  readonly onDidOpenRepository?: vscode.Event<GitRepository>
  readonly onDidCloseRepository?: vscode.Event<GitRepository>
}

function isApi(value: unknown): value is GitApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'repositories' in value &&
    Array.isArray(value.repositories)
  )
}

function hasGetApi(value: unknown): value is { getAPI(version: 1): unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getAPI' in value &&
    typeof value.getAPI === 'function'
  )
}

/** The git API, or null without the git extension (disabled, or a fork without it). */
export async function gitApi(log: Log): Promise<GitApi | null> {
  const extension = vscode.extensions.getExtension('vscode.git')
  if (extension === undefined) return null
  try {
    const exports: unknown = extension.isActive ? extension.exports : await extension.activate()
    if (!hasGetApi(exports)) return null
    const api = exports.getAPI(1)
    return isApi(api) ? api : null
  } catch (error) {
    log.warn(`the git extension did not answer: ${describeError(error)}`)
    return null
  }
}
