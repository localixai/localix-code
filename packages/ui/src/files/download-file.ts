/**
 * Downloads a file from the active computer to this device through `FilesPort`: reads its full
 * bytes (streaming slices past localixd's 4 MiB preview cap when `files.download` is present,
 * falling back to `files.bytes` or UTF-8 `files.open`), hands a Blob to a temporary `<a download>`
 * link, and reports failures through the page's toast.
 */
import { sizeOf } from '../home/machine-section.tsx'
import { showToast } from '../toast/store.ts'
import type { Bytes, FilesPort } from './files-port.ts'
import { mediaOf } from './media.ts'

/** Delay before revoking the download object URL so mobile browsers can start the transfer. */
const REVOKE_AFTER_MS = 60_000

/** Whether `files` can read raw bytes for downloading. */
export const canDownloadFiles = (files: FilesPort): boolean =>
  files.download !== undefined || files.bytes !== undefined

/** Returns a file download callback when viewing a remote computer whose files port reads bytes. */
export const remoteDownloader = (
  files: FilesPort,
  onDisk: unknown,
): ((path: string) => void) | undefined =>
  onDisk === undefined && canDownloadFiles(files)
    ? (path) => void downloadFile(files, path)
    : undefined

/** Extracts the base filename for the browser's Save As / Downloads target. */
export function downloadName(path: string): string {
  const clean = path.replace(/\/+$/, '')
  const name = clean.slice(clean.lastIndexOf('/') + 1)
  return name === '' ? 'download' : name
}

async function readForDownload(files: FilesPort, path: string): Promise<Bytes> {
  if (files.download !== undefined) return files.download(path)
  if (files.bytes !== undefined) return files.bytes(path)
  const opened = await files.open(path)
  if ('text' in opened) return { data: new TextEncoder().encode(opened.text) }
  if ('gone' in opened) return { gone: true }
  return { note: opened.note }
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

/** Reads `path` from `files` and starts a browser download; returns true when started. */
export async function downloadFile(files: FilesPort, path: string): Promise<boolean> {
  const result = await readForDownload(files, path)
  if ('data' in result) {
    const type = mediaOf(path)?.type ?? 'application/octet-stream'
    triggerBrowserDownload(result.data, downloadName(path), type)
    return true
  }
  if ('tooLarge' in result) {
    showToast(`This file is too large to download (${sizeOf(result.tooLarge)}).`, 'error')
  } else if ('gone' in result) {
    showToast('This file is no longer there.', 'error')
  } else {
    showToast(result.note, 'error')
  }
  return false
}
