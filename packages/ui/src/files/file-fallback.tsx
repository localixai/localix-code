/**
 * Quiet centered empty state for files that cannot be displayed inline (too large or binary):
 * shows the file's icon, name, explanation, and a single Download / progress / Open action so a
 * user never stares at a blank pane hunting for the corner arrow.
 */
import { useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { sizeOf } from '../home/machine-section.tsx'
import { canDownloadFiles, downloadFile, downloadName } from './download-file.ts'
import type { DownloadItem } from './download-store.ts'
import { downloadsNow, latestDownloadFor, onDownloads } from './download-store.ts'
import { FileGlyph } from './file-glyph.tsx'
import type { FilesPort } from './files-port.ts'

function savedMeta(item: DownloadItem): string {
  const place = item.place ? `Saved to ${item.place}` : 'Saved'
  return item.done > 0 ? `${place} · ${sizeOf(item.done)}` : place
}

function SavedActions({
  item,
  downloadable,
  onDownload,
}: {
  readonly item: DownloadItem
  readonly downloadable: boolean
  readonly onDownload: () => void
}) {
  return (
    <div className="lx-file-fallback-actions">
      <span className="lx-file-fallback-meta">{savedMeta(item)}</span>
      <div className="lx-file-fallback-buttons">
        {item.open ? (
          <Button look="ink" small onClick={item.open}>
            Open
          </Button>
        ) : null}
        {item.share ? (
          <Button look="quiet" small onClick={item.share}>
            Share
          </Button>
        ) : null}
        {item.reveal ? (
          <Button look="quiet" small onClick={item.reveal}>
            Show in Finder
          </Button>
        ) : null}
        {downloadable ? (
          <Button look="quiet" small onClick={onDownload}>
            Download Again
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export function FileFallback({
  files,
  path,
  note,
}: {
  readonly files: FilesPort
  readonly path: string
  readonly note: string
}) {
  const items = useSyncExternalStore(onDownloads, downloadsNow, downloadsNow)
  const latest = latestDownloadFor(items, path)
  const name = downloadName(path)
  const downloadable = canDownloadFiles(files)
  const busy = latest?.phase === 'downloading'
  const saved = latest?.phase === 'done'
  const share =
    busy && latest.total !== null && latest.total > 0 ? latest.done / latest.total : null
  const start = () => void downloadFile(files, path, { silentToast: true })
  return (
    <div className="lx-file-fallback">
      <FileGlyph name={name} size={36} />
      <p className="lx-file-fallback-name">{name}</p>
      <p className="lx-file-fallback-note">{note}</p>
      {busy ? (
        <div className="lx-file-fallback-progress">
          <ProgressBar share={share} label={`Downloading ${name}`} />
          <span className="lx-file-fallback-meta">
            {share !== null
              ? `${Math.round(share * 100)}% · ${sizeOf(latest.done)} of ${sizeOf(latest.total ?? 0)}`
              : 'Downloading…'}
          </span>
        </div>
      ) : saved ? (
        <SavedActions item={latest} downloadable={downloadable} onDownload={start} />
      ) : downloadable ? (
        <div className="lx-file-fallback-actions">
          <Button look="ink" small onClick={start}>
            Download
          </Button>
        </div>
      ) : null}
    </div>
  )
}
