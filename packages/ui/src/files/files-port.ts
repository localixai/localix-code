/**
 * What a page does to its project's files, given by the host: the runtime's `filesOf` over
 * localixd answers it, and a test gives a stand-in. Each operation answers with what came of it,
 * never throws for a refusal: a sentence the ui shows as it is.
 */

import type { FileHeard, FileReading, FileSpan, Stamp } from '@localix-code/contracts'

/** A file opened to edit: its text and the hash a save names as its base; none there; or why
 * there is no text to edit (binary, too large, unreadable). */
export type Opened =
  | { readonly text: string; readonly hash: string; readonly stamp?: Stamp }
  | { readonly gone: true }
  | { readonly note: string }

/** Writes base64 file chunks straight to disk on a native shell without buffering in JS memory. */
export interface DownloadSink {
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

/** A file's bytes, for a picture, a film or a sound drawn in a tab: the bytes, streamed byte
 * count, its size past the read's limit, gone, or why it was not read. */
export type Bytes =
  | { readonly data: Uint8Array; readonly stamp?: Stamp }
  | { readonly streamed: number }
  | { readonly tooLarge: number }
  | { readonly gone: true }
  | { readonly note: string }

/** A save: kept, with the disk's new hash; refused as the disk moved under it; or why not. */
export type Saved =
  | { readonly hash: string }
  | { readonly conflict: true }
  | { readonly why: string }

/** Files and folders whose path holds a query, at most a page of them. */
export interface Found {
  readonly matches: readonly { readonly path: string; readonly folder: boolean }[]
  readonly more: boolean
}

export interface FilesPort {
  /** The project's folder, absolute, for Copy Path. */
  readonly root: string
  readonly open: (path: string) => Promise<Opened>
  /** The file's bytes; absent where the host cannot read them, and a picture is then its note. */
  readonly bytes?: (path: string) => Promise<Bytes>
  /** The file's size and time, read from it anew; rejects where it cannot be read. Absent where the
   *  host reads files whole alone, as `read` is. */
  readonly stamp?: (path: string) => Promise<Stamp>
  /** Any part of the file as it goes, for a film or a sound (`media-source.ts`). */
  readonly read?: (path: string, span: FileSpan, heard: FileHeard) => FileReading
  /** Reads the file's full bytes (chunked past the 4 MiB preview cap) for downloading. */
  readonly download?: (path: string, hooks?: DownloadHooks) => Promise<Bytes>
  /** Writes `text` over the version `base` names; null base: the file must not exist. */
  readonly save: (path: string, text: string, base: string | null) => Promise<Saved>
  /** A new empty file or a folder; null once made, else why not. */
  readonly create: (path: string, what: 'file' | 'folder') => Promise<string | null>
  readonly rename: (from: string, to: string) => Promise<string | null>
  /** A copy of `from` at `to`, never over what is there; absent where the host cannot copy. */
  readonly copy?: (from: string, to: string) => Promise<string | null>
  /** A new file at `path` with `data` (base64), never over what is there; absent where the host
   * cannot write bytes. */
  readonly upload?: (path: string, data: string) => Promise<string | null>
  /** To the trash, a folder with what it holds. */
  readonly remove: (path: string) => Promise<string | null>
  readonly search: (query: string) => Promise<Found>
}
