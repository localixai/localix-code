/**
 * What a host hears from localixd apart from the core: a folder's files changed
 * (`_ai.localix/files/changed`, for the folders the host watches), and each new connection, so
 * the host asks again what a connection held (a watch ends with its connection), and the devices
 * with a screen as any client starts or stops one (`_ai.localix/screens/changed`). Listeners are
 * added and taken away at any time; the link delivers only its current connection's notes.
 */
import type {
  ClientNotificationHandlers,
  FilesChangedNotification,
  ScreensChangedNotification,
} from '@localix-ai/localixd-sdk'

export type HostNoteHandlers = Pick<
  ClientNotificationHandlers,
  '_ai.localix/files/changed' | '_ai.localix/screens/changed'
>

export class HostNotes {
  private readonly changed = new Set<(note: FilesChangedNotification) => void>()
  private readonly screens = new Set<(note: ScreensChangedNotification) => void>()
  private readonly opened = new Set<() => void>()

  /** Hears every `files/changed`; returns how to stop. */
  onFilesChanged(listener: (note: FilesChangedNotification) => void): () => void {
    this.changed.add(listener)
    return () => void this.changed.delete(listener)
  }

  /** Hears the devices each time a client started or stopped one; returns how to stop. */
  onScreensChanged(listener: (note: ScreensChangedNotification) => void): () => void {
    this.screens.add(listener)
    return () => void this.screens.delete(listener)
  }

  /** Hears each connection made; returns how to stop. */
  onConnected(listener: () => void): () => void {
    this.opened.add(listener)
    return () => void this.opened.delete(listener)
  }

  /** The SDK's handlers for one connection, delivering only while `current` says it is current. */
  handlers(current: () => boolean): HostNoteHandlers {
    return {
      '_ai.localix/files/changed': (note) => {
        if (current()) for (const listener of this.changed) listener(note)
      },
      '_ai.localix/screens/changed': (note) => {
        if (current()) for (const listener of this.screens) listener(note)
      },
    }
  }

  /** A connection was made. */
  connected(): void {
    for (const listener of this.opened) listener()
  }
}
