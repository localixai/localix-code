/**
 * The workspace folders followed through localixd: each is watched (`files/watch`) on every
 * connection, since a watch ends with its connection, and when the folders change; each
 * `files/changed` goes to every listener. Nothing here touches the disk.
 */
import type { FilesChangedNotification } from '@localix-ai/localixd-sdk'
import type { HostNotes } from './host-notes.ts'
import type { Request } from './daemon-files.ts'
import type { Log } from './log.ts'
import { describeError } from './log.ts'

export class ProjectWatch {
  private watched = new Set<string>()
  private readonly stops = new Set<() => void>()

  constructor(
    private readonly request: Request,
    private readonly notes: HostNotes,
    private readonly folders: () => readonly string[],
    private readonly log: Log,
  ) {
    this.stops.add(
      notes.onConnected(() => {
        this.watched = new Set()
        void this.follow()
      }),
    )
  }

  /** Hears each connection made: what was read before it (or before a drop) is read again. */
  onReached(listener: () => void): () => void {
    const raw = this.notes.onConnected(listener)
    const stop = () => {
      this.stops.delete(stop)
      raw()
    }
    this.stops.add(stop)
    return stop
  }

  /** Hears every change localixd reports in the folders; returns how to stop. */
  onChanged(listener: (note: FilesChangedNotification) => void): () => void {
    const raw = this.notes.onFilesChanged(listener)
    const stop = () => {
      this.stops.delete(stop)
      raw()
    }
    this.stops.add(stop)
    return stop
  }

  /** Watches the folders the workspace has now and stops watching the ones it no longer has. */
  async follow(): Promise<void> {
    const now = new Set(this.folders())
    const gone = [...this.watched].filter((root) => !now.has(root))
    const added = [...now].filter((root) => !this.watched.has(root))
    this.watched = now
    await Promise.all([
      ...gone.map((root) => this.ask('_ai.localix/files/unwatch', root, now)),
      ...added.map((root) => this.ask('_ai.localix/files/watch', root, now)),
    ])
  }

  dispose(): void {
    for (const stop of this.stops) stop()
    this.stops.clear()
  }

  private async ask(
    method: '_ai.localix/files/watch' | '_ai.localix/files/unwatch',
    root: string,
    generation: Set<string>,
  ): Promise<void> {
    try {
      await this.request(method, { root })
    } catch (error) {
      if (method === '_ai.localix/files/watch' && this.watched === generation) {
        this.watched.delete(root)
      }
      this.log.warn(
        `${method === '_ai.localix/files/watch' ? 'watching' : 'unwatching'} ${root}: ${describeError(error)}`,
      )
    }
  }
}
