/**
 * The core's `read` and `write` ports over localixd's files methods (`_ai.localix/files/read`,
 * `files/write`), for every host: the files live where localixd runs, so a host never reads or
 * writes the disk itself, and the daemon's grants decide what it may touch. A path is read inside
 * the deepest of the host's folders that holds it (the chat's folder, the editor's workspace
 * folders); one outside them all is refused before anything is asked. A write is the daemon's
 * compare-and-swap: the file is replaced only while it still has the hash it had when it was read
 * with the text expected, so an undo never overwrites what changed since. The same calls read a
 * file's bytes, for what a chat attaches.
 */
import type { AgentRequests, FilesReadResult, OursOf, Requester } from '@localix-ai/localixd-sdk'

/** A request of a host's own to localixd's extension, typed by its contract. */
export type Request = Requester<OursOf<AgentRequests>>['request']

/**
 * A `Request` answered by `answer`, by the method's name and the params as sent: a stand-in
 * daemon for a test, which answers what the case needs and nothing is checked of its shape.
 */
export function standIn(answer: (method: string, params: unknown) => Promise<unknown>): Request {
  return ((method: string, params: unknown) => answer(method, params)) as Request
}

/** localixd's answer to a write whose base is no longer the file's. */
const CONFLICT = -32010

/** A file's place as the files methods take it: one of the host's folders, and the path in it. */
export type Place = {
  readonly root: string
  readonly path: string
}

/** Why a path was not read: it lies outside every folder of the host. */
export class OutsideFolders extends Error {
  constructor(readonly path: string) {
    super(`${path} is outside this window's folders`)
    this.name = 'OutsideFolders'
  }
}

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)

/**
 * `path` inside the deepest of `roots` that holds it; null outside them all, or for a path that
 * steps up (`..`) or is not absolute. A root is a place of its own (`path` empty).
 */
export function placeIn(roots: readonly string[], path: string): Place | null {
  if (!path.startsWith('/') || path.split('/').includes('..')) return null
  const at = trimmed(path)
  const holding = roots
    .map(trimmed)
    .filter((root) => at === root || at.startsWith(root === '/' ? '/' : `${root}/`))
    .toSorted((a, b) => b.length - a.length)[0]
  if (holding === undefined) return null
  const inside = at === holding ? '' : at.slice(holding === '/' ? 1 : holding.length + 1)
  return { root: holding, path: inside }
}

/** The bytes of a file a chat attaches: its size, and its bytes while it is small enough. */
export interface FileBytes {
  readonly size: number
  /** Null past the daemon's read limit. */
  readonly bytes: Uint8Array | null
}

function decoded(data: string): Uint8Array {
  return Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
}

export function daemonFiles(request: Request, roots: () => readonly string[]) {
  const placed = (path: string): Place => {
    const place = placeIn(roots(), path)
    if (place === null) throw new OutsideFolders(path)
    return place
  }
  const readHashed = async (place: Place) => {
    const read: FilesReadResult = await request('_ai.localix/files/read', place)
    // A whole read always carries its hash; a text without one (never sent) is not trusted to
    // save against, so a write is never made without the base it was read at.
    return read.text === undefined || read.hash === undefined
      ? null
      : { text: read.text, hash: read.hash }
  }
  return {
    /** A file's text, or null when it is binary, too large or gone; refused outside the folders. */
    read: async (path: string): Promise<string | null> =>
      (await readHashed(placed(path)))?.text ?? null,
    /** Replaces a file's text while it reads `expected`; whether it did. */
    write: async (path: string, expected: string, text: string): Promise<boolean> => {
      const place = placed(path)
      const now = await readHashed(place)
      if (now === null || now.text !== expected) return false
      try {
        await request('_ai.localix/files/write', { ...place, text, base: now.hash })
        return true
      } catch (error) {
        if ((error as { readonly code?: unknown } | null)?.code === CONFLICT) return false
        throw error
      }
    },
    /** A file's bytes, whatever they are; refused outside the folders. */
    bytes: async (path: string): Promise<FileBytes> => {
      const read = await request('_ai.localix/files/read', { ...placed(path), bytes: true })
      return { size: read.size, bytes: read.data === undefined ? null : decoded(read.data) }
    },
  }
}
