/**
 * A project's files through localixd, as an editor and a tree need them: a file opened with its
 * hash (`files/read`), or gone, or why it has no text; its bytes for what is drawn rather than read; a save against the hash it was based on
 * (`files/write`, `base`; null writes a file that must not exist), refused as a conflict when the
 * disk moved; a new file or folder, a rename, a delete to the person's trash, a search by
 * name (`files/search`), and any part of a file as it goes (`files/reads.ts`). A refusal comes back as one sentence for the person, never thrown.
 */
import type { FileHeard, FileReading, FileSpan, Stamp } from '@localix-code/contracts'
import { RpcError } from '@localix-ai/localixd-sdk'

import { bytesOf } from './base64.ts'
import type { Request } from './daemon-files.ts'
import { FileReads } from './files/reads.ts'
import { describeError } from './log.ts'

/** localixd's code for a write whose base is no longer the file's. */
const CONFLICT = -32010
/** Chunk size (2 MiB) when streaming a file larger than localixd's 4 MiB whole-read limit. */
const DOWNLOAD_CHUNK_BYTES = 2 * 1024 * 1024
/** Upper bound (128 MiB) on remote browser downloads held in memory before handing to a Blob. */
const MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024
/** Upper bound (512 MiB) when streaming slices straight to the host's native file saver. */
const MAX_STREAM_BYTES = 512 * 1024 * 1024

/** Writes base64 file chunks straight to disk on a native shell without buffering in JS memory. */
interface DownloadSink {
  readonly begin: (size: number) => Promise<void>
  readonly write: (chunkBase64: string) => Promise<void>
  readonly finish: () => Promise<void>
  readonly abort: () => Promise<void>
}

/** Optional hooks for download progress and native streaming writes. */
export interface DownloadHooks {
  readonly onProgress?: (done: number, total: number) => void
  readonly sink?: DownloadSink
}

/** A file opened: its text and hash, gone from the disk, or why it has no text to show. */
export type Opened =
  | { readonly text: string; readonly hash: string; readonly stamp: Stamp }
  | { readonly gone: true }
  | { readonly note: string }

/** A file's bytes, for a picture, a film or a sound: the bytes, streamed byte count, its size
 * past the read's limit (localixd sends no bytes then), gone, or why it was not read. */
export type Bytes =
  | { readonly data: Uint8Array; readonly stamp?: Stamp }
  | { readonly streamed: number }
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

/** The `kind` of localixd's refusal of a files call; null for any other error. */
export const kindOf = (error: unknown): string | null => {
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

/** The kinds `files/search` names that a client opens: a file, or a folder to show. */
const FOLDER: Readonly<Record<string, boolean>> = { file: false, dir: true }

/** Null when `call` went through, else why it was refused. */
const done = (call: Promise<unknown>): Promise<string | null> =>
  call.then(
    () => null,
    (error: unknown) => sayWhy(error),
  )

/** Splits an absolute path into `{ root, path }` for localixd; relative paths keep `root`. */
function fileTarget(root: string, path: string): { readonly root: string; readonly path: string } {
  if (!path.startsWith('/')) return { root, path }
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path
  const slash = clean.lastIndexOf('/')
  return { root: slash <= 0 ? '/' : clean.slice(0, slash), path: clean.slice(slash + 1) }
}

interface SliceRead {
  readonly request: Request
  readonly target: { readonly root: string; readonly path: string }
  readonly size: number
  readonly modified: number
  readonly hooks?: DownloadHooks | undefined
}

/** Why a sliced read stopped, in the words of its note. */
class SliceStopped extends Error {}

/** Why a file was not read: gone, else one sentence with the reason. */
function unread(error: unknown): { readonly gone: true } | { readonly note: string } {
  if (error instanceof SliceStopped) return { note: error.message }
  if (kindOf(error) === 'missing') return { gone: true }
  return { note: `This file could not be read: ${sayWhy(error)}` }
}

/** `write` between the native saver's begin and finish; once begun, a failure aborts it. */
async function saved<T>(sink: DownloadSink, size: number, write: () => Promise<T>): Promise<T> {
  await sink.begin(size)
  try {
    const written = await write()
    await sink.finish()
    return written
  } catch (error) {
    await sink.abort().catch(() => undefined)
    throw error
  }
}

function sliceProblem(
  slice: { readonly size: number; readonly modified: number; readonly data?: string },
  expected: { readonly size: number; readonly modified: number },
): string | null {
  if (slice.size !== expected.size || slice.modified !== expected.modified) {
    return 'This file changed while downloading. Try again.'
  }
  return slice.data === undefined ? NOTES.binary : null
}

/** Reads a file larger than localixd's 4 MiB whole-read cap slice by slice, each given to `take`
 *  as its base64 text at its offset, which answers where the next one starts; fails cleanly if the
 *  file changes on the way. Answers how far it read. */
async function readSlices(
  { request, target, size, modified, hooks }: SliceRead,
  take: (data: string, offset: number, length: number) => Promise<number>,
): Promise<number> {
  let offset = 0
  hooks?.onProgress?.(0, size)
  while (offset < size) {
    const length = Math.min(DOWNLOAD_CHUNK_BYTES, size - offset)
    const slice = await request('_ai.localix/files/read', {
      ...target,
      bytes: true,
      offset,
      length,
    })
    const problem = sliceProblem(slice, { size, modified })
    if (problem !== null) throw new SliceStopped(problem)
    const next = await take(slice.data ?? '', offset, length)
    if (next === offset) break
    offset = next
    hooks?.onProgress?.(offset, size)
  }
  return offset
}

/** A large file's slices: written straight to `hooks.sink` where there is one, else held whole. */
async function downloadSlices(ask: SliceRead): Promise<Bytes> {
  const { size, hooks } = ask
  const sink = hooks?.sink
  if (sink !== undefined) {
    const write = () =>
      readSlices(ask, async (data, offset, length) => {
        await sink.write(data)
        return Math.min(size, offset + length)
      })
    return { streamed: await saved(sink, size, write) }
  }
  const out = new Uint8Array(size)
  await readSlices(ask, async (data, offset) => {
    const bytes = bytesOf(data)
    out.set(bytes.subarray(0, size - offset), offset)
    return offset + bytes.length
  })
  return { data: out }
}

async function downloadEntry(
  request: Request,
  root: string,
  path: string,
  hooks?: DownloadHooks,
): Promise<Bytes> {
  try {
    const target = fileTarget(root, path)
    const read = await request('_ai.localix/files/read', { ...target, bytes: true })
    const { data, size } = read
    if (data !== undefined) {
      const sink = hooks?.sink
      if (sink !== undefined) {
        hooks?.onProgress?.(0, size)
        await saved(sink, size, () => sink.write(data))
        hooks?.onProgress?.(size, size)
        return { streamed: size }
      }
      hooks?.onProgress?.(size, size)
      return { data: bytesOf(data) }
    }
    if (!read.tooLarge) return { note: NOTES.binary }
    const limit = hooks?.sink !== undefined ? MAX_STREAM_BYTES : MAX_DOWNLOAD_BYTES
    if (size > limit) return { tooLarge: size }
    return await downloadSlices({ request, target, size, modified: read.modified, hooks })
  } catch (error) {
    return unread(error)
  }
}

const stampOf = ({ size, modified }: Stamp): Stamp => ({ size, modified })

export function filesOf(request: Request, root: string, reads = new FileReads(request, null)) {
  return {
    open: async (path: string): Promise<Opened> => {
      try {
        const read = await request('_ai.localix/files/read', fileTarget(root, path))
        // A whole read always carries its hash; only a slice has none, and this never asks one.
        if (read.text !== undefined && read.hash !== undefined) {
          return { text: read.text, hash: read.hash, stamp: stampOf(read) }
        }
        return { note: read.tooLarge ? NOTES.tooLarge : NOTES.binary }
      } catch (error) {
        return unread(error)
      }
    },
    bytes: async (path: string): Promise<Bytes> => {
      try {
        const read = await request('_ai.localix/files/read', {
          ...fileTarget(root, path),
          bytes: true,
        })
        if (read.data !== undefined) return { data: bytesOf(read.data), stamp: stampOf(read) }
        return read.tooLarge ? { tooLarge: read.size } : { note: NOTES.binary }
      } catch (error) {
        return unread(error)
      }
    },
    stamp: (path: string): Promise<Stamp> => reads.stamp(fileTarget(root, path)),
    read: (path: string, span: FileSpan, heard: FileHeard): FileReading =>
      reads.read({ target: fileTarget(root, path), span }, heard, sayWhy),
    download: (path: string, hooks?: DownloadHooks): Promise<Bytes> =>
      downloadEntry(request, root, path, hooks),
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
