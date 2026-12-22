/**
 * Downloads a file from the active computer to this device through `FilesPort` and records each
 * transfer in `download-store.ts`. When the host registers a native `FileSaver` (Android
 * `MediaStore.Downloads`, macOS `~/Downloads`), slices stream straight to disk without buffering
 * the whole file in JS memory, and the completion toast offers Open/Show only after the write
 * actually finishes. Plain browsers fall back to a Blob `<a download>` link.
 */
import { sizeOf } from '../home/machine-section.tsx'
import { showToast, type ToastOptions } from '../toast/store.ts'
import {
  failDownload,
  finishDownload,
  startDownload,
  updateDownloadProgress,
} from './download-store.ts'
import type { Bytes, FilesPort } from './files-port.ts'
import { extensionOf } from './file-types.ts'
import { mediaOf } from './media.ts'

/** Delay before revoking the download object URL so mobile browsers can start the transfer. */
const REVOKE_AFTER_MS = 60_000

/** Common non-media MIME types so Android and desktop shells hand downloads to the right app. */
const MIME_BY_EXT: Readonly<Record<string, string>> = {
  apk: 'application/vnd.android.package-archive',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  json: 'application/json',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  dmg: 'application/x-apple-diskimage',
}

export interface DownloadOptions {
  /** Suppresses the completion toast when the caller already shows inline saved status. */
  readonly silentToast?: boolean
}

/** A saved file reported by the host's native saver once flushed and finalized on disk. */
export interface SavedFile {
  readonly name: string
  /** Friendly destination folder shown to the user (e.g. `Downloads/Localix Code`, `Downloads`). */
  readonly place: string
  readonly open?: (() => void) | undefined
  readonly share?: (() => void) | undefined
  readonly reveal?: (() => void) | undefined
}

/** One active native save stream. */
export interface SaveSession {
  readonly write: (chunkBase64: string) => Promise<void>
  readonly finish: () => Promise<SavedFile>
  readonly abort: () => Promise<void>
}

/** Host capability that saves remote files directly into the device's Downloads folder. */
export interface FileSaver {
  readonly begin: (name: string, mime: string, size: number | null) => Promise<SaveSession>
}

let activeSaver: FileSaver | null = null

/** Registers (or clears) the host's native file saver once at startup (`platform/index.ts`). */
export function setFileSaver(saver: FileSaver | null): void {
  activeSaver = saver
}

/** The files of a host that reads a file's full bytes. */
type Downloads = Required<Pick<FilesPort, 'download'>>

/** Whether `files` can read raw bytes for downloading. */
export const canDownloadFiles = (files: FilesPort): files is FilesPort & Downloads =>
  files.download !== undefined

/** Returns a file download callback when viewing a remote computer whose files port reads bytes. */
export const remoteDownloader = (
  files: FilesPort,
  onDisk: unknown,
): ((path: string) => void) | undefined =>
  onDisk === undefined && canDownloadFiles(files)
    ? (path) => {
        void downloadFile(files, path)
      }
    : undefined

/** Extracts the base filename for the browser's Save As / Downloads target. */
export function downloadName(path: string): string {
  const clean = path.replace(/\/+$/, '')
  const name = clean.slice(clean.lastIndexOf('/') + 1)
  return name === '' ? 'download' : name
}

/** Resolves a download's MIME type from its extension before falling back to generic bytes. */
export function downloadMime(path: string): string {
  const name = downloadName(path)
  return mediaOf(name)?.type ?? MIME_BY_EXT[extensionOf(name)] ?? 'application/octet-stream'
}

function triggerBrowserDownload(data: Uint8Array, name: string, type: string): void {
  const blob = new Blob([data as BlobPart], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}

function failureReason(
  result: Exclude<Bytes, { readonly data: Uint8Array } | { readonly streamed: number }>,
): string {
  if ('tooLarge' in result)
    return `This file is too large to download (${sizeOf(result.tooLarge)}).`
  if ('gone' in result) return 'This file is no longer there.'
  return result.note
}

function savedToast(
  saved: SavedFile,
  bytes: number,
): { readonly text: string; readonly options: ToastOptions } {
  const parts = [saved.place, bytes > 0 ? sizeOf(bytes) : ''].filter((part) => part !== '')
  const detail = parts.length > 0 ? parts.join(' · ') : undefined
  const action =
    saved.open !== undefined
      ? { label: 'Open', run: saved.open }
      : saved.reveal !== undefined
        ? { label: 'Show', run: saved.reveal }
        : undefined
  return { text: `Saved ${saved.name}`, options: { detail, action } }
}

function recordSaved(id: number, saved: SavedFile, bytes: number, silentToast: boolean): true {
  finishDownload(id, {
    name: saved.name,
    bytes,
    place: saved.place,
    open: saved.open,
    share: saved.share,
    reveal: saved.reveal,
  })
  if (!silentToast) {
    const toast = savedToast(saved, bytes)
    showToast(toast.text, 'done', toast.options)
  }
  return true
}

interface SinkHolder {
  session: SaveSession | null
  saved: SavedFile | null
}

interface SinkArgs {
  readonly id: number
  readonly name: string
  readonly mime: string
  readonly saver: FileSaver
  readonly holder: SinkHolder
}

function makeSink({ id, name, mime, saver, holder }: SinkArgs) {
  return {
    begin: async (size: number) => {
      updateDownloadProgress(id, 0, size)
      holder.session = await saver.begin(name, mime, size)
    },
    write: async (chunkBase64: string) => {
      if (holder.session === null) throw new Error('Save session was not started.')
      await holder.session.write(chunkBase64)
    },
    finish: async () => {
      if (holder.session === null) throw new Error('Save session was not started.')
      holder.saved = await holder.session.finish()
      holder.session = null
    },
    abort: async () => {
      const current = holder.session
      holder.session = null
      if (current !== null) await current.abort()
    },
  }
}

/** A file read whole, given to the browser to save. */
function saveInBrowser(id: number, data: Uint8Array, name: string, silentToast: boolean): true {
  triggerBrowserDownload(data, name, downloadMime(name))
  finishDownload(id, { bytes: data.byteLength, place: 'Downloads' })
  if (!silentToast) showToast(`Downloaded ${name} (${sizeOf(data.byteLength)})`)
  return true
}

/** Reads `path` from `files`, streams to the native saver when available (else browser Blob),
 *  updates the session download ledger, and reports the real result through the toast. */
export async function downloadFile(
  files: Downloads,
  path: string,
  options?: DownloadOptions,
): Promise<boolean> {
  const name = downloadName(path)
  const mime = downloadMime(path)
  const silentToast = options?.silentToast === true
  const saver = activeSaver
  const id = startDownload({
    name,
    path,
    retry: () => {
      void downloadFile(files, path, options)
    },
  })
  const holder: SinkHolder = { session: null, saved: null }
  try {
    const result = await files.download(path, {
      onProgress: (done, total) => updateDownloadProgress(id, done, total),
      ...(saver === null ? {} : { sink: makeSink({ id, name, mime, saver, holder }) }),
    })
    if ('streamed' in result && holder.saved !== null) {
      return recordSaved(id, holder.saved, result.streamed, silentToast)
    }
    if ('data' in result) return saveInBrowser(id, result.data, name, silentToast)
    const reason = 'streamed' in result ? 'The file could not be saved.' : failureReason(result)
    failDownload(id, reason)
    showToast(reason, 'error')
    return false
  } catch (error) {
    if (holder.session !== null) {
      const current = holder.session
      holder.session = null
      await current.abort().catch(() => undefined)
    }
    const reason = error instanceof Error ? error.message : String(error)
    failDownload(id, reason)
    showToast(`Could not save ${name}: ${reason}`, 'error')
    return false
  }
}
