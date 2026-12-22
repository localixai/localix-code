/**
 * Session-scoped download ledger shared across the title bar, phone line, file fallback cards,
 * and download triggers. Pure: no React, no platform calls. Finished items are capped so long
 * sessions stay bounded.
 */

export type DownloadPhase = 'downloading' | 'done' | 'failed'

export interface DownloadItem {
  readonly id: number
  readonly name: string
  readonly path: string
  readonly phase: DownloadPhase
  readonly done: number
  readonly total: number | null
  /** Readable saved folder label (e.g. `Downloads/Localix Code` or `Downloads`). */
  readonly place: string | null
  readonly error: string | null
  readonly open?: (() => void) | undefined
  readonly share?: (() => void) | undefined
  readonly reveal?: (() => void) | undefined
  readonly retry?: (() => void) | undefined
}

export interface DownloadsSummary {
  readonly active: number
  /** Combined 0..1 fraction across active downloads with known sizes; null when indeterminate. */
  readonly fraction: number | null
}

const MOST_FINISHED = 20
const IS_ACTIVE: Readonly<Record<DownloadPhase, boolean>> = {
  downloading: true,
  done: false,
  failed: false,
}

let items: readonly DownloadItem[] = []
let nextId = 0
const listeners = new Set<() => void>()

const emit = () => {
  for (const listener of listeners) listener()
}

function trimmed(list: readonly DownloadItem[]): readonly DownloadItem[] {
  let finished = 0
  return list.filter((item) => {
    if (IS_ACTIVE[item.phase]) return true
    finished += 1
    return finished <= MOST_FINISHED
  })
}

function patch(id: number, update: Partial<DownloadItem>): void {
  let changed = false
  const next = items.map((item) => {
    if (item.id !== id) return item
    changed = true
    return { ...item, ...update }
  })
  if (!changed) return
  items = trimmed(next)
  emit()
}

/** Records a new active download and returns its id. */
export function startDownload(input: {
  readonly name: string
  readonly path: string
  readonly retry?: (() => void) | undefined
}): number {
  nextId += 1
  const id = nextId
  const entry: DownloadItem = {
    id,
    name: input.name,
    path: input.path,
    phase: 'downloading',
    done: 0,
    total: null,
    place: null,
    error: null,
    ...(input.retry === undefined ? {} : { retry: input.retry }),
  }
  items = trimmed([entry, ...items])
  emit()
  return id
}

/** Updates transferred bytes for download `id`. */
export function updateDownloadProgress(id: number, done: number, total: number): void {
  patch(id, { done, total: total > 0 ? total : null })
}

/** Marks download `id` complete with its saved destination and optional native actions. */
export function finishDownload(
  id: number,
  done: {
    readonly name?: string
    readonly bytes: number
    readonly place: string | null
    readonly open?: (() => void) | undefined
    readonly share?: (() => void) | undefined
    readonly reveal?: (() => void) | undefined
  },
): void {
  const existing = items.find((item) => item.id === id)
  patch(id, {
    phase: 'done',
    name: done.name ?? existing?.name ?? 'download',
    done: done.bytes,
    total: done.bytes > 0 ? done.bytes : (existing?.total ?? null),
    place: done.place,
    error: null,
    open: done.open,
    share: done.share,
    reveal: done.reveal,
    retry: undefined,
  })
}

/** Marks download `id` failed with a short user-facing reason. */
export function failDownload(id: number, error: string): void {
  patch(id, { phase: 'failed', error })
}

/** Removes one finished or failed entry from the list. */
export function removeDownload(id: number): void {
  const next = items.filter((item) => item.id !== id)
  if (next.length === items.length) return
  items = next
  emit()
}

/** Clears all non-active entries while keeping transfers in flight. */
export function clearFinishedDownloads(): void {
  const next = items.filter((item) => IS_ACTIVE[item.phase])
  if (next.length === items.length) return
  items = next
  emit()
}

/** Current download list, newest first. */
export const downloadsNow = (): readonly DownloadItem[] => items

/** Subscribes to changes in the download list. */
export function onDownloads(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Resets the ledger (tests only). */
export function resetDownloads(): void {
  items = []
  nextId = 0
  emit()
}

/** How much of `item` has come, 0..1; null while its size is not known. */
export const shareOf = ({ done, total }: DownloadItem): number | null =>
  total !== null && total > 0 ? Math.min(1, done / total) : null

/** Summary of active downloads for the bar indicator. */
export function downloadsSummary(list: readonly DownloadItem[]): DownloadsSummary {
  const running = list.filter((item) => IS_ACTIVE[item.phase])
  if (running.length === 0) return { active: 0, fraction: null }
  let done = 0
  let total = 0
  let allKnown = true
  for (const item of running) {
    if (item.total === null || item.total <= 0) {
      allKnown = false
      break
    }
    done += Math.min(item.done, item.total)
    total += item.total
  }
  return {
    active: running.length,
    fraction: allKnown && total > 0 ? Math.min(1, Math.max(0, done / total)) : null,
  }
}

/** Latest entry matching `path`, if one exists in this session. */
export const latestDownloadFor = (
  list: readonly DownloadItem[],
  path: string,
): DownloadItem | null => list.find((item) => item.path === path) ?? null
