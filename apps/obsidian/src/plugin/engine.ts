/**
 * localixd for the chats of this vault's window: found on this computer and never put there or
 * changed by the plugin (the community catalogue lets no plugin install what it needs), with a
 * `localixd acp` for each chat, all of which reach the one shared daemon. A chat that found none
 * says how to install it, and looks again when the person comes back to the window.
 */
import type { HostEvent } from '@localix-code/core'
import type { Found } from '@localix-code/local-daemon'
import { DaemonProcess, locateDaemon } from '@localix-code/local-daemon'
import type { DaemonPort, Log } from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'

import type { OwnSettings } from './settings.ts'

/** This product's name, as an agent and the person are told it. */
export const PRODUCT = 'Localix Code for Obsidian'

export interface EnginePorts {
  readonly settings: () => OwnSettings
  readonly log: Log
}

export class Engine {
  private readonly chats = new Set<() => void>()

  constructor(private readonly ports: EnginePorts) {}

  /** A chat comes: `back` is called when the window comes to the front, until the returned call. */
  join(back: () => void): () => void {
    this.chats.add(back)
    return () => this.chats.delete(back)
  }

  /** A chat's own `localixd acp`, gone with the chat. */
  daemon(parts: {
    readonly feed: (event: HostEvent) => void
    readonly open: (transport: Transport) => Promise<void>
  }): DaemonPort {
    return new DaemonProcess({
      locate: () => this.locate(),
      emit: parts.feed,
      connect: parts.open,
      missing: (searched) => parts.feed({ kind: 'missing', searched }),
      log: this.ports.log,
    })
  }

  /** The window came to the front. */
  focused(): void {
    for (const back of this.chats) back()
  }

  private locate(): Promise<Found> {
    return locateDaemon(this.ports.settings().daemonPath)
  }
}
