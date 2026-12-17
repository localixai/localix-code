/**
 * A project's files through localixd, as an editor and a tree need them: a file opened with its
 * hash (`files/read`), or gone, or why it has no text; its bytes for what is drawn rather than read; a save against the hash it was based on
 * (`files/write`, `base`; null writes a file that must not exist), refused as a conflict when the
 * disk moved; a new file or folder, a rename, a delete to the person's trash, and a search by
 * name (`files/search`). A refusal comes back as one sentence for the person, never thrown.
 */
import { RpcError } from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'
import { describeError } from './log.ts'

/** localixd's code for a write whose base is no longer the file's. */
const CONFLICT = -32010
/** Chunk size (2 MiB) when streaming a file larger than localixd's 4 MiB whole-read limit. */
const DOWNLOAD_CHUNK_BYTES = 2 * 1024 * 1024
/** Upper bound (128 MiB) on remote browser downloads held in memory before handing to a Blob. */
const MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024

/** A file opened: its text and hash, gone from the disk, or why it has no text to show. */
export type Opened =
  | { readonly text: string; readonly hash: string }
  | { readonly gone: true }
  | { readonly note: string }

/** A file's bytes, for a picture, a film or a sound: the bytes, its size past the read's limit
 * (localixd sends no bytes then), gone, or why it was not read. */
export type Bytes =
  | { readonly data: Uint8Array }
  | { readonly tooLarge: number }
  | { readonly gone: true }
  | { readonly note: string }

/** A save answered: kept (the disk's new hash), refused as the disk moved, or why not. */
export type Saved =
  | { readonly hash: string }
  | { readonly conflict: true }
  | { readonly why: string }

export interface Found {
  readonly matches: readonly { readonly path: string; readonly folder: boolean }[]
  /** More matched than were sent. */
  readonly more: boolean
}

/** Why a files call was refused, by the `kind` localixd puts in its error's data. */
const WHY: Readonly<Record<string, string>> = {
  outside: 'That place is outside the project.',
  missing: 'Nothing is there any more.',
  conflict: 'Something is already there.',
  exists: 'Something is already there.',
  'not-a-file': 'That is not a file.',
  'not-a-folder': 'That is not a folder.',
  'not-empty': 'That folder is not empty.',
}

const kindOf = (error: unknown): string | null => {
  if (!(error instanceof RpcError)) return null
  const data = error.data
  const kind = typeof data === 'object' && data !== null ? (data as { kind?: unknown }).kind : null
  return typeof kind === 'string' ? kind : null
}

/** The sentence a refusal is told in: its kind's, else localixd's own words. */
const sayWhy = (error: unknown): string => WHY[kindOf(error) ?? ''] ?? describeError(error)

const NOTES: Readonly<Record<'binary' | 'tooLarge', string>> = {
  binary: 'This file has no text to show.',
  tooLarge: 'This file is too large to show here.',
}

const decoded = (data: string): Uint8Array =>
  Uint8Array.from(atob(data), (char) => char.charCodeAt(0))

/** The kinds `files/search` names that a client opens: a file, or a folder to show. */
const FOLDER: Readonly<Record<string, boolean>> = { file: false, dir: true }

/** Null when `call` went through, else why it was refused. */
const done = (call: Promise<unknown>): Promise<string | null> =>
  call.then(
    () => null,
    (error: unknown) => sayWhy(error),
  )

/** Splits an absolute path into `{ root, path }` for localixd; relative paths keep `root`. */
export function fileTarget(
  root: string,
  path: string,
): { readonly root: string; readonly path: string } {
  if (!path.startsWith('/')) return { root, path }
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path
  const slash = clean.lastIndexOf('/')
  return { root: slash <= 0 ? '/' : clean.slice(0, slash), path: clean.slice(slash + 1) }
}

/** Reads a file larger than localixd's 4 MiB whole-read cap in slices, failing cleanly if the
 *  file changes mid-download. */
async function readSlices(
  request: Request,
  target: { readonly root: string; readonly path: string },
  size: number,
  modified: number,
): Promise<Bytes> {
  const out = new Uint8Array(size)
  let offset = 0
  while (offset < size) {
    const length = Math.min(DOWNLOAD_CHUNK_BYTES, size - offset)
    const slice = await request('_ai.localix/files/read', {
      ...target,
      bytes: true,
      offset,
      length,
    })
    if (slice.size !== size || slice.modified !== modified) {
      return { note: 'This file changed while downloading. Try again.' }
    }
    if (slice.data === undefined) return { note: NOTES.binary }
    const chunk = decoded(slice.data)
    if (chunk.length === 0) break
    out.set(chunk.subarray(0, size - offset), offset)
    offset += chunk.length
  }
  return { data: out }
}

export function filesOf(request: Request, root: string) {
  return {
    open: async (path: string): Promise<Opened> => {
      try {
        const read = await request('_ai.localix/files/read', fileTarget(root, path))
        // A whole read always carries its hash; only a slice has none, and this never asks one.
        if (read.text !== undefined && read.hash !== undefined) {
          return { text: read.text, hash: read.hash }
        }
        return { note: read.tooLarge ? NOTES.tooLarge : NOTES.binary }
      } catch (error) {
        if (kindOf(error) === 'missing') return { gone: true }
        return { note: `This file could not be read: ${sayWhy(error)}` }
      }
    },
    bytes: async (path: string): Promise<Bytes> => {
      try {
        const read = await request('_ai.localix/files/read', {
          ...fileTarget(root, path),
          bytes: true,
        })
        if (read.data !== undefined) return { data: decoded(read.data) }
        return read.tooLarge ? { tooLarge: read.size } : { note: NOTES.binary }
      } catch (error) {
        if (kindOf(error) === 'missing') return { gone: true }
        return { note: `This file could not be read: ${sayWhy(error)}` }
      }
    },
    download: async (path: string): Promise<Bytes> => {
      try {
        const target = fileTarget(root, path)
        const read = await request('_ai.localix/files/read', { ...target, bytes: true })
        if (read.data !== undefined) return { data: decoded(read.data) }
        if (!read.tooLarge) return { note: NOTES.binary }
        if (read.size > MAX_DOWNLOAD_BYTES) return { tooLarge: read.size }
        return await readSlices(request, target, read.size, read.modified)
      } catch (error) {
        if (kindOf(error) === 'missing') return { gone: true }
        return { note: `This file could not be read: ${sayWhy(error)}` }
      }
    },
    save: async (path: string, text: string, base: string | null): Promise<Saved> => {
      try {
        const kept = await request('_ai.localix/files/write', {
          ...fileTarget(root, path),
          text,
          base,
        })
        return { hash: kept.hash }
      } catch (error) {
        if (error instanceof RpcError && error.code === CONFLICT) return { conflict: true }
        return { why: sayWhy(error) }
      }
    },
    /** A new empty file, or a folder; null once made, else why not. */
    create: (path: string, what: 'file' | 'folder'): Promise<string | null> =>
      done(
        what === 'folder'
          ? request('_ai.localix/files/mkdir', { root, path })
          : request('_ai.localix/files/write', { root, path, text: '', base: null }),
      ),
    rename: (from: string, to: string): Promise<string | null> =>
      done(request('_ai.localix/files/rename', { root, from, to })),
    /** A copy of a file or a whole folder, never over what is there. */
    copy: (from: string, to: string): Promise<string | null> =>
      done(request('_ai.localix/files/copy', { root, from, to })),
    /** A new file of bytes (base64), dropped from the computer; never over what is there. */
    upload: (path: string, data: string): Promise<string | null> =>
      done(request('_ai.localix/files/write', { root, path, data, base: null })),
    /** To the person's trash, a folder with what it holds. */
    remove: (path: string): Promise<string | null> =>
      done(request('_ai.localix/files/delete', { root, path, recursive: true, trash: true })),
    search: async (query: string): Promise<Found> => {
      const found = await request('_ai.localix/files/search', { root, query })
      return {
        matches: found.matches.flatMap((match) => {
          const folder = FOLDER[match.kind]
          return folder === undefined ? [] : [{ path: match.path, folder }]
        }),
        more: found.truncated,
      }
    },
  }
}
