/**
 * The project's files as this extension reaches them: always through localixd's files methods,
 * never the disk. The core's file ports (a file's text, its replacement while unchanged), the
 * bytes of a file the person picked to attach, what is at a path (a link in a transcript), a
 * folder's entries and a search by name (the `@` list). A path from a page or an agent is read
 * only inside the workspace folders; a file the person picked in the editor's dialog is read in
 * its own folder, since they chose it.
 */
import { basename, dirname, join } from 'node:path'

import type { FileBytes, Place, Request } from '@localix-code/runtime'
import { daemonFiles, OutsideFolders, placeIn } from '@localix-code/runtime'

/** What is at a path. */
export type Found = 'file' | 'folder' | 'none'

/** One entry of a folder, as the `@` list shows it. */
export interface Entry {
  readonly name: string
  readonly folder: boolean
}

/** A file or folder found by name, by its absolute path. */
export interface Named {
  readonly path: string
  readonly folder: boolean
}

/** The kinds of entry a person can open, by whether each is a folder; any other is left out. */
const IS_FOLDER: Readonly<Record<string, boolean | undefined>> = { file: false, dir: true }

/** A link is what it points at. */
const ENTRY_KIND: Readonly<
  Record<string, ((entry: { readonly target?: string }) => string) | undefined>
> = { link: (entry) => entry.target ?? 'other' }

/** The `-32602` refusal of a files call, by its `data.kind`; anything else is no kind. */
function refusal(error: unknown): string | null {
  const { code, data } = (error ?? {}) as { readonly code?: unknown; readonly data?: unknown }
  const kind = (data as { readonly kind?: unknown } | null | undefined)?.kind
  return code === -32602 && typeof kind === 'string' ? kind : null
}

/** A missing entry (`-32002`), or a refusal that says nothing is there to read. */
const nothing = (error: unknown): boolean =>
  (error as { readonly code?: unknown } | null)?.code === -32002 || refusal(error) !== null

/** A path in its own folder: what the person chose. */
const own = (path: string): Place => ({ root: dirname(path), path: basename(path) })

/** Says, in words, that a path outside every project folder was not read or written. */
export type Refused = (text: string) => void

export class ProjectFiles {
  private readonly ports: ReturnType<typeof daemonFiles>
  /** The outside paths already said: each is said once. */
  private readonly said = new Set<string>()

  /**
   * `roots`: the folders an agent's or a page's path may name (the workspace's and the chats'
   * own); `refused` says to the person what was kept outside them.
   */
  constructor(
    private readonly request: Request,
    private readonly roots: () => readonly string[],
    private readonly refused: Refused = () => undefined,
  ) {
    this.ports = daemonFiles(request, roots)
  }

  /** A file's text, or null; a path outside the project folders is refused, and said. */
  read(path: string): Promise<string | null> {
    return this.ports.read(path).catch((error: unknown) => this.outside(error, 'read'))
  }

  /** Replaces a file's text while it reads `expected`; whether it did. */
  write(path: string, expected: string, text: string): Promise<boolean> {
    return this.ports
      .write(path, expected, text)
      .catch((error: unknown) => this.outside(error, 'changed') ?? false)
  }

  private outside(error: unknown, what: 'read' | 'changed'): null {
    if (!(error instanceof OutsideFolders)) throw error
    if (!this.said.has(error.path)) {
      this.said.add(error.path)
      this.refused(
        `Localix Code ${what === 'read' ? 'did not read' : 'did not change'} ${error.path}: it is outside the workspace and the chats' folders.`,
      )
    }
    return null
  }

  /**
   * What is at `path`, asked in the project folder holding it: a folder lists, anything else
   * refuses to. Outside every project folder nothing is asked: it is none.
   */
  async found(path: string): Promise<Found> {
    const place = placeIn(this.roots(), path)
    if (place === null) return 'none'
    try {
      await this.request('_ai.localix/files/list', place)
      return 'folder'
    } catch (error) {
      if (refusal(error) === 'not-a-folder') return 'file'
      if (nothing(error)) return 'none'
      throw error
    }
  }

  /** A file the person picked or dropped: a folder, or a file with its size and bytes. */
  async picked(path: string): Promise<{ readonly folder: true } | (FileBytes & { folder: false })> {
    try {
      const read = await this.request('_ai.localix/files/read', { ...own(path), bytes: true })
      const bytes =
        read.data === undefined ? null : Uint8Array.from(Buffer.from(read.data, 'base64'))
      return { folder: false, size: read.size, bytes }
    } catch (error) {
      if (refusal(error) === 'not-a-file') return { folder: true }
      throw error
    }
  }

  /** A workspace folder's entries at `path`; none outside the workspace folders. */
  async entries(path: string): Promise<readonly Entry[]> {
    const place = placeIn(this.roots(), path)
    if (place === null) return []
    const listed = await this.request('_ai.localix/files/list', place)
    return listed.entries.flatMap((entry) => {
      const folder = IS_FOLDER[ENTRY_KIND[entry.kind]?.(entry) ?? entry.kind]
      return folder === undefined ? [] : [{ name: entry.name, folder }]
    })
  }

  /** Files and folders named like `text` in every workspace folder, best first in each. */
  async search(text: string, limit: number): Promise<readonly Named[]> {
    const found = await Promise.all(
      this.roots().map(async (root) => {
        const answer = await this.request('_ai.localix/files/search', { root, query: text, limit })
        return answer.matches.flatMap((match) => {
          const folder = IS_FOLDER[match.kind]
          return folder === undefined ? [] : [{ path: join(root, match.path), folder }]
        })
      }),
    )
    return found.flat().slice(0, limit)
  }
}
