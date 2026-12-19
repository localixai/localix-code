/**
 * The quiet Downloads button and panel in the window bar and phone line. Hidden until a download
 * starts in the session; shows a circular progress ring while transfers are active and opens a
 * `Popover` (mouse) or bottom `Drawer` (touch) listing progress, saved location, and actions.
 */
import { useRef, useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { Popover } from '../controls/popover.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { sizeOf } from '../home/machine-section.tsx'
import { Icon } from '../icons/icon.tsx'
import { useCoarse } from '../lib/screen.ts'
import {
  clearFinishedDownloads,
  downloadsNow,
  downloadsSummary,
  onDownloads,
  removeDownload,
  type DownloadItem,
  type DownloadPhase,
} from './download-store.ts'
import { FileGlyph } from './file-glyph.tsx'

const META_BY_PHASE: Readonly<Record<DownloadPhase, (item: DownloadItem) => string>> = {
  downloading: (item) => {
    if (item.total !== null && item.total > 0) {
      const pct = Math.min(100, Math.round((item.done / item.total) * 100))
      return `${pct}% · ${sizeOf(item.done)} of ${sizeOf(item.total)}`
    }
    return 'Downloading…'
  },
  failed: (item) => item.error ?? 'Failed',
  done: (item) => {
    const parts: string[] = []
    if (item.done > 0) parts.push(sizeOf(item.done))
    if (item.place !== null && item.place !== '') parts.push(item.place)
    return parts.join(' · ') || 'Saved'
  },
}

/** Circular progress indicator drawn behind the download icon while transfers run. */
function Ring({ fraction }: { readonly fraction: number | null }) {
  const known = fraction !== null
  return (
    <svg
      className="lx-dl-ring"
      data-indeterminate={known ? undefined : ''}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle className="lx-dl-ring-track" cx="12" cy="12" r="10" pathLength={1} />
      <circle
        className="lx-dl-ring-fill"
        cx="12"
        cy="12"
        r="10"
        pathLength={1}
        strokeDasharray={known ? `${Math.max(fraction, 0.08)} 1` : '0.28 0.72'}
      />
    </svg>
  )
}

function DownloadRow({ item, close }: { readonly item: DownloadItem; readonly close: () => void }) {
  const active = item.phase === 'downloading'
  const saved = item.phase === 'done'
  const failed = item.phase === 'failed'
  const share = active && item.total !== null && item.total > 0 ? item.done / item.total : null
  return (
    <li className="lx-dl-row" data-status={item.phase}>
      <span className="lx-dl-icon" aria-hidden="true">
        <FileGlyph name={item.name} size={18} />
      </span>
      <div className="lx-dl-body">
        <span className="lx-dl-name">{item.name}</span>
        <span className="lx-dl-meta">{META_BY_PHASE[item.phase](item)}</span>
        {active ? (
          <div className="lx-dl-bar">
            <ProgressBar share={share} label={`Downloading ${item.name}`} />
          </div>
        ) : null}
      </div>
      <div className="lx-dl-acts">
        {saved && item.open !== undefined ? (
          <IconButton
            icon="open"
            label={`Open ${item.name}`}
            title="Open"
            size="sm"
            onClick={() => {
              close()
              item.open?.()
            }}
          />
        ) : null}
        {saved && item.reveal !== undefined ? (
          <IconButton
            icon="folder"
            label={`Show ${item.name}`}
            title="Show in Finder"
            size="sm"
            onClick={() => {
              close()
              item.reveal?.()
            }}
          />
        ) : null}
        {saved && item.share !== undefined ? (
          <IconButton
            icon="link"
            label={`Share ${item.name}`}
            title="Share"
            size="sm"
            onClick={() => {
              close()
              item.share?.()
            }}
          />
        ) : null}
        {failed && item.retry !== undefined ? (
          <IconButton
            icon="retry"
            label={`Retry ${item.name}`}
            title="Retry"
            size="sm"
            onClick={() => item.retry?.()}
          />
        ) : null}
        {active ? null : (
          <IconButton
            icon="cross"
            label={`Remove ${item.name}`}
            title="Remove"
            size="sm"
            onClick={() => removeDownload(item.id)}
          />
        )}
      </div>
    </li>
  )
}

function DownloadsPanel({
  items,
  close,
  showHead,
}: {
  readonly items: readonly DownloadItem[]
  readonly close: () => void
  readonly showHead: boolean
}) {
  const canClear = items.some((item) => item.phase !== 'downloading')
  return (
    <div className="lx-dl-panel">
      {showHead ? (
        <div className="lx-dl-head">
          <span className="lx-dl-title">Downloads</span>
          {canClear ? (
            <Button look="quiet" small onClick={clearFinishedDownloads}>
              Clear
            </Button>
          ) : null}
        </div>
      ) : null}
      <ul className="lx-dl-list" aria-label="Downloads">
        {items.map((item) => (
          <DownloadRow key={item.id} item={item} close={close} />
        ))}
      </ul>
    </div>
  )
}

/** Bar trigger for session downloads; renders nothing until the first download begins. */
export function DownloadsButton({
  className = 'lx-window-action',
  iconSize = 16,
}: {
  readonly className?: string
  readonly iconSize?: number
}) {
  const items = useSyncExternalStore(onDownloads, downloadsNow, downloadsNow)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const coarse = useCoarse()
  if (items.length === 0) return null
  const summary = downloadsSummary(items)
  const canClear = items.some((item) => item.phase !== 'downloading')
  const label =
    summary.active > 0
      ? summary.fraction !== null
        ? `Downloads (${Math.round(summary.fraction * 100)}%)`
        : 'Downloading…'
      : 'Downloads'
  const close = () => setOpen(false)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`${className} lx-dl-trigger`}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((was) => !was)}
      >
        {summary.active > 0 ? <Ring fraction={summary.fraction} /> : null}
        <Icon name="download" size={iconSize} />
      </button>
      {open ? (
        coarse ? (
          <Drawer
            open={open}
            close={close}
            title="Downloads"
            fit
            head={{
              lead: <Icon name="download" size={16} />,
              tools: canClear ? (
                <Button look="quiet" small onClick={clearFinishedDownloads}>
                  Clear
                </Button>
              ) : undefined,
            }}
          >
            <DownloadsPanel items={items} close={close} showHead={false} />
          </Drawer>
        ) : (
          <Popover
            open={open}
            close={close}
            anchor={anchor}
            side="bottom"
            align="end"
            fixed
            className="lx-dl-popover"
          >
            <DownloadsPanel items={items} close={close} showHead />
          </Popover>
        )
      ) : null}
    </>
  )
}
