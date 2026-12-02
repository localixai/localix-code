/**
 * The `links` answer: each path a page found in the transcript, tried against the session's
 * folder and the workspace folders (`parse-link.ts`), checked on disk through a bounded cache of
 * what each absolute path is; a bare file name with no match there is looked up by name in the
 * workspace (one match is a hit). The cache keeps misses too, and a file watcher drops entries
 * where files are created or deleted. Every candidate gets a hit, a miss with a null path included.
 */
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'

import type { LinkHit } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { SLOW_BUDGET_MS } from '../mentions/budgeted.ts'
import { withinBudget } from '../mentions/budget.ts'
import { MENTION_EXCLUDE } from '../mentions/mention-glob.ts'
import { describeError } from '@localix-code/runtime'
import { Lru } from './lru.ts'
import type { OnDisk } from './resolve-link.ts'
import { resolveLink } from './resolve-link.ts'

const CACHE_SIZE = 1024

async function statOf(path: string): Promise<OnDisk> {
  try {
    const info = await stat(path)
    return info.isDirectory() ? 'folder' : 'file'
  } catch {
    // Not there, or not readable: either way no link.
    return 'none'
  }
}

/** What the cache knows: a path's kind on disk, or the one file a bare name stands for. */
type Known = { readonly onDisk: OnDisk } | { readonly unique: string | null }

/** Names live beside paths in one cache under a key no path can have. */
const nameKey = (name: string): string => `\u0000name:${name}`

/** Characters a glob would read; a name with them is not searched. */
const GLOB_SPECIAL = /[*?[\]{}!,\\]/

export class LinkResolver {
  private readonly cache = new Lru<Known>(CACHE_SIZE)

  constructor(private readonly log: Log) {}

  register(): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*', false, true, false)
    const drop = (uri: vscode.Uri): void => {
      this.cache.dropUnder(uri.fsPath)
      this.cache.dropUnder(nameKey(basename(uri.fsPath)))
    }
    watcher.onDidCreate(drop)
    watcher.onDidDelete(drop)
    return watcher
  }

  async resolve(base: string | null, candidates: readonly string[]): Promise<readonly LinkHit[]> {
    const roots = {
      base,
      folders: (vscode.workspace.workspaceFolders ?? [])
        .filter((folder) => folder.uri.scheme === 'file')
        .map((folder) => folder.uri.fsPath),
      home: homedir(),
    }
    const lookups = {
      onDisk: (path: string) => this.onDisk(path),
      byName: (name: string) => this.byName(name),
    }
    return Promise.all(candidates.map((text) => resolveLink(text, roots, lookups)))
  }

  private async onDisk(path: string): Promise<OnDisk> {
    const known = this.cache.get(path)
    if (known !== undefined && 'onDisk' in known) return known.onDisk
    const found = await statOf(path)
    this.cache.set(path, { onDisk: found })
    return found
  }

  /** The one workspace file named `name`, within the search budget; not cached when late. */
  private async byName(name: string): Promise<string | null> {
    const known = this.cache.get(nameKey(name))
    if (known !== undefined && 'unique' in known) return known.unique
    if (GLOB_SPECIAL.test(name)) return null
    const source = new vscode.CancellationTokenSource()
    try {
      const search = vscode.workspace.findFiles(`**/${name}`, MENTION_EXCLUDE, 2, source.token)
      const done = await withinBudget(Promise.resolve(search), SLOW_BUDGET_MS, () =>
        source.cancel(),
      )
      if (done === null) {
        this.log.debug(`link ${name}: no answer from the file search within ${SLOW_BUDGET_MS} ms`)
        return null
      }
      const files = done.value.filter((uri) => uri.scheme === 'file')
      const unique = files.length === 1 && files[0] !== undefined ? files[0].fsPath : null
      this.cache.set(nameKey(name), { unique })
      return unique
    } catch (error) {
      this.log.warn(`link ${name}: ${describeError(error)}`)
      return null
    } finally {
      source.dispose()
    }
  }
}
