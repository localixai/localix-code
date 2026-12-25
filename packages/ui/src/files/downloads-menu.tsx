/**
 * The quiet Downloads button and panel in the window bar and phone line. Hidden until a download
 * starts in the session; shows a circular progress ring while transfers are active and opens a
 * `Popover` (mouse) or bottom `Drawer` (touch) listing progress, saved location, and actions.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { Popover } from '../controls/popover.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { sizeOf } from '../home/machine-section.tsx'
import { Icon } from '../icons/icon.tsx'
import { focusLost } from '../lib/caret.ts'
import { useCoarse } from '../lib/screen.ts'
import {
  clearFinishedDownloads,
  downloadsNow,
  downloadsSummary,
  onDownloads,
  removeDownload,
  shareOf,
  type DownloadItem,
  type DownloadPhase,
} from './download-store.ts'
import { FileGlyph } from './file-glyph.tsx'

/** How far a download is, in words. */
export function progressWords(item: DownloadItem): string {
  const share = shareOf(item)
  if (share === null) return 'Downloading…'
  return `${Math.round(share * 100)}% · ${sizeOf(item.done)} of ${sizeOf(item.total ?? 0)}`
}

const META_BY_PHASE: Readonly<Record<DownloadPhase, (item: DownloadItem) => string>> = {
  downloading: progressWords,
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
            <ProgressBar share={shareOf(item)} label={`Downloading ${item.name}`} />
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

/** The downloads' rows, under `head` where the surface around them draws none of its own. */
function DownloadsPanel({
  items,
  close,
  head,
}: {
  readonly items: readonly DownloadItem[]
  readonly close: () => void
  readonly head?: ReactNode
}) {
  return (
    <div className="lx-dl-panel">
      {head}
      <ul className="lx-dl-list" aria-label="Downloads">
        {items.map((item) => (
          <DownloadRow key={item.id} item={item} close={close} />
        ))}
      </ul>
    </div>
  )
}

/**
 * The list floating by its button, under a mouse. It is drawn in the page's floating layer, far from
 * the button for the keyboard, so it takes the focus as it opens (Tab then goes through its rows),
 * and again when the row that had it goes.
 */
function FloatingPanel(props: Parameters<typeof DownloadsPanel>[0]) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => panel.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    if (focusLost()) panel.current?.focus({ preventScroll: true })
  }, [props.items])
  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label="Downloads" className="lx-dl-float">
      <DownloadsPanel {...props} />
    </div>
  )
}

/** The button's name: how far the downloads under way are, when that is known. */
function triggerWords({ active, fraction }: ReturnType<typeof downloadsSummary>): string {
  if (active === 0) return 'Downloads'
  return fraction === null ? 'Downloading…' : `Downloads (${Math.round(fraction * 100)}%)`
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
  const clear = items.some((item) => item.phase !== 'downloading') ? (
    <Button look="quiet" small onClick={clearFinishedDownloads}>
      Clear
    </Button>
  ) : undefined
  const label = triggerWords(summary)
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
              tools: clear,
            }}
          >
            <DownloadsPanel items={items} close={close} />
          </Drawer>
        ) : (
          <Popover
            open={open}
            close={close}
            onEscape={() => {
              close()
              anchor.current?.focus()
            }}
            anchor={anchor}
            side="bottom"
            align="end"
            fixed
            className="lx-dl-popover"
          >
            <FloatingPanel
              items={items}
              close={close}
              head={
                <div className="lx-dl-head">
                  <span className="lx-dl-title">Downloads</span>
                  {clear}
                </div>
              }
            />
          </Popover>
        )
      ) : null}
    </>
  )
}
