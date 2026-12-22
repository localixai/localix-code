/**
 * The `links` answer: each path a page found in the transcript, tried against the session's
 * folder and the workspace folders (`link-candidates.ts`), asked of localixd through a bounded cache of
 * what each absolute path is; a bare file name with no match there is looked up by name in the
 * workspace folders (one match is a hit). The cache keeps misses too, and drops what is under a
 * folder localixd says changed. Every candidate gets a hit, a miss with a null path included.
 */
import { homedir } from 'node:os'
import { basename } from 'node:path'

import type { LinkHit } from '@localix-code/contracts'
import type { FilesChangedNotification } from '@localix-ai/localixd-sdk'
import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'

import { SLOW_BUDGET_MS, withinBudget } from '../mentions/budget.ts'
import type { ProjectFiles } from '../project/project-files.ts'
import { Lru } from './lru.ts'
import type { OnDisk } from './resolve-link.ts'
import { resolveLink } from './resolve-link.ts'

const CACHE_SIZE = 1024
/** As many matches of a name as it takes to know whether it is one. */
const NAME_MATCHES = 20

/** What the cache knows: a path's kind, or the one file a bare name stands for. */
type Known = { readonly onDisk: OnDisk } | { readonly unique: string | null }

/** Names live beside paths in one cache under a key no path can have. */
const nameKey = (name: string): string => `\u0000name:${name}`

export class LinkResolver {
  private readonly cache = new Lru<Known>(CACHE_SIZE)

  constructor(
    private readonly files: ProjectFiles,
    private readonly folders: () => readonly string[],
    private readonly log: Log,
  ) {}

  /** A folder's files changed: what is known under it, and every name, is asked again. */
  changed(note: FilesChangedNotification): void {
    const dirs = note.dirs ?? ['']
    for (const dir of dirs) this.cache.dropUnder(dir === '' ? note.root : `${note.root}/${dir}`)
    this.cache.dropStarting(nameKey(''))
  }

  async resolve(base: string | null, candidates: readonly string[]): Promise<readonly LinkHit[]> {
    const roots = { base, folders: this.folders(), home: homedir() }
    const lookups = {
      onDisk: (path: string) => this.onDisk(path),
      byName: (name: string) => this.byName(name),
    }
    return Promise.all(candidates.map((text) => resolveLink(text, roots, lookups)))
  }

  private async onDisk(path: string): Promise<OnDisk> {
    const known = this.cache.get(path)
    if (known !== undefined && 'onDisk' in known) return known.onDisk
    const found = await this.files.found(path).catch((error: unknown) => {
      this.log.debug(`link ${path}: ${describeError(error)}`)
      return 'none' as const
    })
    this.cache.set(path, { onDisk: found })
    return found
  }

  /** The one workspace file named `name`, within the search budget; not cached when late. */
  private async byName(name: string): Promise<string | null> {
    const known = this.cache.get(nameKey(name))
    if (known !== undefined && 'unique' in known) return known.unique
    try {
      const done = await withinBudget(
        this.files.search(name, NAME_MATCHES),
        SLOW_BUDGET_MS,
        () => {},
      )
      if (done === null) {
        this.log.debug(`link ${name}: no answer from the file search within ${SLOW_BUDGET_MS} ms`)
        return null
      }
      const files = done.value.filter((one) => !one.folder && basename(one.path) === name)
      const unique = files.length === 1 && files[0] !== undefined ? files[0].path : null
      this.cache.set(nameKey(name), { unique })
      return unique
    } catch (error) {
      this.log.warn(`link ${name}: ${describeError(error)}`)
      return null
    }
  }
}
