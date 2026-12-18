/**
 * Every chat page the host draws into, by its `ViewId`: the sidebar and each editor tab. The
 * core's posts reach a page only after its `ready` (the core sends a snapshot then, so earlier
 * ops are not needed); what the host itself posts (an `insert`, a `route`, `focus`) waits for
 * `ready` instead, even before the page exists, so a command that reveals a page is not lost.
 */
import type { HostMessage, Intent, ViewId } from '@localix-code/contracts'

export interface PageSink {
  post(message: HostMessage): void
}

interface Entry {
  readonly sink: PageSink
  ready: boolean
  readonly waiting: HostMessage[]
}

const MAX_WAITING = 64

/** Sees what reaches each page and what it sends (the native titles follow its route). */
export interface HubWatcher {
  seen(view: ViewId | null, value: HostMessage | Intent): void
  gone(view: ViewId): void
}

export class ViewHub {
  private readonly entries = new Map<ViewId, Entry>()
  /** Host posts to a page that is being created (a sidebar revealed for the first time). */
  private readonly early = new Map<ViewId, HostMessage[]>()
  private watcher: HubWatcher | null = null

  watch(watcher: HubWatcher): void {
    this.watcher = watcher
  }

  /** An intent a page sent, for the watcher. */
  fromPage(view: ViewId, intent: Intent): void {
    this.watcher?.seen(view, intent)
  }

  add(view: ViewId, sink: PageSink): void {
    const waiting = this.early.get(view) ?? []
    this.early.delete(view)
    this.entries.set(view, { sink, ready: false, waiting })
  }

  remove(view: ViewId): void {
    this.entries.delete(view)
    this.early.delete(view)
    this.watcher?.gone(view)
  }

  has(view: ViewId): boolean {
    return this.entries.has(view)
  }

  /**
   * The page came up: it takes the core's posts from now, `announce` tells the core (which posts
   * the snapshot and its route), and only then what the host left waiting is sent, so a route a
   * command chose is not overwritten by the one the core remembered.
   */
  markReady(view: ViewId, announce: () => void): void {
    const entry = this.entries.get(view)
    if (entry === undefined) return
    entry.ready = true
    announce()
    for (const message of entry.waiting.splice(0)) entry.sink.post(message)
  }

  /** The page went away and will greet again (a hidden sidebar's webview is rebuilt). */
  markGone(view: ViewId): void {
    const entry = this.entries.get(view)
    if (entry !== undefined) entry.ready = false
  }

  /** The pages that are up. */
  readyViews(): readonly ViewId[] {
    return [...this.entries].filter(([, entry]) => entry.ready).map(([id]) => id)
  }

  /** A core post: to one ready page, or to every ready page when `view` is null. */
  postFromCore(view: ViewId | null, message: HostMessage): void {
    this.watcher?.seen(view, message)
    for (const [id, entry] of this.entries) {
      if ((view === null || view === id) && entry.ready) entry.sink.post(message)
    }
  }

  /** A host post: sent now when the page is ready, else when it greets. */
  postFromHost(view: ViewId, message: HostMessage): void {
    this.watcher?.seen(view, message)
    const entry = this.entries.get(view)
    if (entry?.ready === true) {
      entry.sink.post(message)
      return
    }
    const waiting = entry?.waiting ?? this.early.get(view) ?? []
    if (entry === undefined) this.early.set(view, waiting)
    waiting.push(message)
    if (waiting.length > MAX_WAITING) waiting.shift()
  }
}
