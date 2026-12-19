/**
 * How the person laid the workspace out, kept between visits: the side's width, the chat's beside
 * the documents, and which of Sessions, Files and Git the side shows. In a store the page gives
 * (the browser's `localStorage`) under one key; what no longer reads (another version's,
 * hand-edited) is left out, so the default stands in for it. A store that refuses a write keeps the
 * layout for this visit only.
 */
import { useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'

import { onResizeReleased, resizeHeld } from '../lib/held-resize.ts'
import type { Keeping } from './docs-store.ts'
import type { Fit } from './panes.ts'
import {
  CHAT_LEAST,
  SIDE_MAX,
  SIDE_MIN,
  chatWidest,
  chatWidth,
  sideMost,
  useFit,
  useWidth,
} from './panes.ts'
import type { SideView } from './side.tsx'
import { SIDE_VIEWS } from './side.tsx'

export interface Layout {
  readonly side?: number
  readonly chat?: number
  readonly view?: SideView
}

export interface LayoutStore {
  readonly subscribe: (listener: () => void) => () => void
  readonly get: () => Layout
  readonly change: (next: Layout) => void
}

/** The widest a chat is kept: past any screen, so a wide one is not cut by a narrow visit. */
const CHAT_KEPT_MAX = 4000

const widthOf = (value: unknown, least: number, most: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most
    ? Math.round(value)
    : undefined

const viewOf = (value: unknown): SideView | undefined => SIDE_VIEWS.find((view) => view === value)

/** A layout read from what was kept, each part that does not read left out. */
export function layoutOf(kept: unknown): Layout {
  if (typeof kept !== 'object' || kept === null) return {}
  const record = kept as Record<string, unknown>
  const side = widthOf(record['side'], SIDE_MIN, SIDE_MAX)
  const chat = widthOf(record['chat'], CHAT_LEAST, CHAT_KEPT_MAX)
  const view = viewOf(record['view'])
  return {
    ...(side === undefined ? {} : { side }),
    ...(chat === undefined ? {} : { chat }),
    ...(view === undefined ? {} : { view }),
  }
}

function readKept(keeping: Keeping, key: string): Layout {
  const kept = keeping.getItem(key)
  if (kept === null) return {}
  try {
    return layoutOf(JSON.parse(kept))
  } catch {
    // Not JSON: something else wrote the key, and the defaults stand.
    return {}
  }
}

export function createLayoutStore(keeping: Keeping, key: string): LayoutStore {
  let layout = readKept(keeping, key)
  let dirty = false
  let stopRelease: (() => void) | null = null
  const listeners = new Set<() => void>()
  const flush = () => {
    stopRelease?.()
    stopRelease = null
    if (!dirty) return
    dirty = false
    try {
      keeping.setItem(key, JSON.stringify(layout))
    } catch {
      // Full or refused (private mode): the layout holds for this visit, which is all it is.
    }
  }
  const write = () => {
    dirty = true
    if (!resizeHeld()) {
      flush()
      return
    }
    if (stopRelease === null) stopRelease = onResizeReleased(flush)
  }
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get: () => layout,
    change: (next) => {
      const read = layoutOf({ ...layout, ...next })
      if (read.side === layout.side && read.chat === layout.chat && read.view === layout.view)
        return
      layout = read
      write()
      for (const listener of listeners) listener()
    },
  }
}

/** A layout for a page that keeps none: the defaults, changed for this visit only. */
const visitLayout = (): LayoutStore => createLayoutStore(NO_KEEPING, '')

const NO_KEEPING: Keeping = { getItem: () => null, setItem: () => undefined }

function useLayout(store: LayoutStore): Layout {
  return useSyncExternalStore(store.subscribe, store.get)
}

/** The chat beside the documents: its width in panes this wide, its widest, and how it is kept. */
export interface ChatPane {
  readonly width: number
  readonly most: number
  readonly set: (width: number) => void
}

/**
 * The workspace as laid out in the element `root` holds: the side's view and width, the chat's
 * beside the documents, each as the person keeps them in `kept` (this visit's alone without),
 * within what the width allows (`panes.ts`).
 */
export function useLaidOut(
  kept: LayoutStore | undefined,
  root: RefObject<HTMLElement | null>,
  docs: boolean,
) {
  const [visit] = useState(visitLayout)
  const keep = kept ?? visit
  const layout = useLayout(keep)
  const width = useWidth(root)
  const laid: Fit = useFit(width, docs, layout.side)
  const room = (width ?? 0) - (laid.side ?? 0)
  const chat: ChatPane = {
    width: chatWidth(room, layout.chat),
    most: chatWidest(room),
    set: (to) => keep.change({ chat: to }),
  }
  return {
    side: layout.view ?? 'sessions',
    setSide: (view: SideView) => keep.change({ view }),
    laid,
    sideResize: {
      most: sideMost(width ?? 0, docs),
      set: (to: number) => keep.change({ side: to }),
    },
    chat,
  }
}
