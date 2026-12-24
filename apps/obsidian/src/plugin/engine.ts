/**
 * localixd for every chat of this vault's window: one installer, one keeper of updates and one
 * guard of the protocol (`packages/local-daemon`), and a `localixd acp` for each chat, all of which
 * reach the one shared daemon. What is found, missing or to be tried again is told to each chat.
 */
import type { HostEvent } from '@localix-code/core'
import type { ViewState } from '@localix-code/contracts'
import type { DaemonCenter, Found, Memory, ToolCommand } from '@localix-code/local-daemon'
import {
  DaemonInstaller,
  DaemonProcess,
  DaemonUpdates,
  locateDaemon,
  ProtocolGuard,
} from '@localix-code/local-daemon'
import type { DaemonPort, Log } from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'

import { nodeNet } from './net.ts'
import type { OwnSettings } from './settings.ts'

/** This product's name, as an agent and the person are told it. */
export const PRODUCT = 'Localix Code for Obsidian'

/** What a chat hears of localixd besides its own connection. */
type Told = Extract<HostEvent, { kind: 'missing' | 'unsupported' | 'newest' | 'retry' | 'wake' }>

export interface EnginePorts {
  readonly settings: () => OwnSettings
  readonly center: DaemonCenter
  readonly memory: Memory
  readonly log: Log
  readonly takeOurs: (link: string) => Promise<boolean>
  /** Where the plugin itself is updated. */
  readonly openPlugins: () => void
}

/** One chat's part of the engine. */
export interface EngineChat {
  readonly hear: (event: Told) => void
  /** The step an install is at, for the page; null when it is done. */
  readonly setup: (step: string | null) => void
}

export class Engine {
  private readonly chats = new Set<EngineChat>()
  private readonly processes = new Set<DaemonProcess>()
  private readonly installer: DaemonInstaller
  private readonly updates: DaemonUpdates
  private readonly guard: ProtocolGuard
  private fallback: ToolCommand | null = null

  constructor(private readonly ports: EnginePorts) {
    const { center, log, memory } = ports
    const autoInstall = (): boolean => ports.settings().autoInstall
    const locate = (): Promise<Found> => this.locate()
    const shared = { center, log, locate, autoInstall, product: PRODUCT, net: nodeNet }
    this.installer = new DaemonInstaller({
      ...shared,
      setup: (step) => {
        for (const chat of this.chats) chat.setup(step)
      },
      retry: () => this.tell({ kind: 'retry' }),
      missing: (searched) => this.tell({ kind: 'missing', searched }),
      unsupported: (system, systems) => this.tell({ kind: 'unsupported', system, systems }),
      newest: () => this.tell({ kind: 'newest' }),
      useFallback: (fallback) => {
        this.fallback = fallback
        for (const process of this.processes) process.useFallback(fallback)
      },
      takeOurs: ports.takeOurs,
    })
    this.updates = new DaemonUpdates({
      ...shared,
      installer: this.installer,
      memory,
      restart: async () => {
        await Promise.all([...this.processes].map((process) => process.stopForRestart(false)))
        this.tell({ kind: 'retry' })
      },
    })
    this.guard = new ProtocolGuard({
      ...shared,
      installer: this.installer,
      updates: this.updates,
      own: [{ label: 'Open Community Plugins', open: ports.openPlugins }],
    })
  }

  /** A chat comes: it hears of localixd until the returned call. */
  join(chat: EngineChat): () => void {
    this.chats.add(chat)
    return () => this.chats.delete(chat)
  }

  /** A chat's own `localixd acp`, gone with the chat. */
  daemon(parts: {
    readonly feed: (event: HostEvent) => void
    readonly open: (transport: Transport) => Promise<void>
  }): DaemonPort {
    const process = new DaemonProcess({
      locate: () => this.locate(),
      emit: parts.feed,
      connect: parts.open,
      missing: (searched) => this.installer.onMissing(searched),
      log: this.ports.log,
    })
    process.useFallback(this.fallback)
    this.processes.add(process)
    return {
      start: () => process.start(),
      stop: () => process.stop(),
      dispose: () => {
        this.processes.delete(process)
        return process.dispose()
      },
    }
  }

  /** A chat's connection changed: a daemon that greeted may want an update or a fix. */
  connection({ phase, daemon }: ViewState['connection']): void {
    if (daemon === null) return
    if (phase === 'ready') this.updates.daemonReady(daemon.version)
    else if (daemon.protocol !== LOCALIX_PROTOCOL)
      this.guard.mismatch(daemon.version, daemon.protocol)
  }

  /** How many turns run, as a chat hears it of the shared daemon: an update waits for none. */
  running(count: number): void {
    this.updates.status(count)
  }

  /** The person pressed Install. */
  install(): void {
    this.installer.installNow()
  }

  /** The window came to the front. */
  focused(): void {
    this.tell({ kind: 'wake' })
    this.updates.focused()
  }

  dispose(): void {
    this.updates.dispose()
  }

  private locate(): Promise<Found> {
    return locateDaemon(this.ports.settings().daemonPath)
  }

  private tell(event: Told): void {
    for (const chat of this.chats) chat.hear(event)
  }
}
