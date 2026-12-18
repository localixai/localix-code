/**
 * The daemon's process: `localixd acp` started by the SDK's `stdioTransport` (literal arguments,
 * no shell, no console window), its stdio the connection's transport, its stderr kept in a ring
 * and streamed to the log, its end reported once (`exited`) after the connection heard it. Never
 * two processes: a start while one runs or is being found is ignored. It is stopped as ACP's stdio
 * transport has it, by closing its input, then asked to stop (`SIGTERM`) and, if still there,
 * killed (`SIGKILL`): the SDK's two due moments, not a period.
 */
import { execFile } from 'node:child_process'

import type { HostEvent } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import { watched } from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'
import type { StdioTransport, TransportEnd } from '@localix-ai/localixd-sdk/node'
import { stdioTransport } from '@localix-ai/localixd-sdk/node'

import type { Found } from './find-binary.ts'
import { childEnv } from './shell-path.ts'
import { StderrRing } from './stderr-ring.ts'

export interface DaemonDeps {
  readonly locate: () => Promise<Found>
  readonly emit: (event: HostEvent) => void
  /**
   * A process is being started: connect over its stdio (what is sent waits for it to start). Settles
   * when the connection will hand nothing more to code: after the last message before its end, or
   * once it was refused.
   */
  readonly connect: (transport: Transport) => Promise<void>
  /** No binary was found: the installer decides whether the core hears `missing`. */
  readonly missing: (searched: readonly string[]) => void
  readonly log: Log
}

const STOP_GRACE_MS = 3000
/** `localixd stop` waits up to 30 s for the shared daemon to end; a little more for the call. */
const SHARED_STOP_MS = 35_000
const NOTHING = (): void => undefined

/** How a process ended, as `exited` and the log say it. */
interface Ending {
  readonly code: number | null
  readonly signal: string | null
  readonly why: string
  /** What the transport said of a failure, kept with the stderr shown. */
  readonly said: string | null
}

/** Each way a transport ends, as the process's end; the stdio transport ends `exit` or `failed`. */
const ENDINGS: {
  readonly [K in TransportEnd['kind']]: (end: Extract<TransportEnd, { kind: K }>) => Ending
} = {
  exit: ({ code, signal }) => ({ code, signal, why: `code ${code}, signal ${signal}`, said: null }),
  failed: ({ message }) => ({ code: null, signal: null, why: message, said: message }),
  closed: ({ code, reason }) => ({ code, signal: null, why: reason, said: null }),
  detached: () => ({ code: null, signal: null, why: 'let go', said: null }),
}

/**
 * The transport as it is, its end also told to `ended`. The SDK's `connect` hears the end only
 * while it runs, and a transport is started once, so a daemon that ends before it answered (or
 * after a refusal, which leaves the process to the host) would otherwise go unheard. `close` and
 * the rest are the transport's own.
 */
export class DaemonProcess {
  private stdio: StdioTransport | null = null
  private locating = false
  private disposed = false
  private held = false
  private generation = 0
  private ended: Promise<void> = Promise.resolve()
  private readonly ring = new StderrRing()
  /** Run when no binary is found (`npx --yes localixd@<v>`); an installed binary always wins. */
  private fallback: { readonly command: string; readonly args: readonly string[] } | null = null

  constructor(private readonly deps: DaemonDeps) {}

  /** Finds the binary and starts it, unless a process runs, is being found, is held for a restart, or was disposed. */
  async start(): Promise<void> {
    if (this.disposed || this.held || this.stdio !== null || this.locating) {
      this.deps.log.debug('localixd is already running; a second start is ignored')
      return
    }
    this.locating = true
    const gen = ++this.generation
    try {
      const found = await this.deps.locate()
      const env = await childEnv()
      if (this.disposed || this.held || gen !== this.generation) return
      if (found.found) {
        this.fallback = null
        this.launch(found.path, ['acp'], env)
      } else if (this.fallback !== null) {
        this.launch(this.fallback.command, [...this.fallback.args, 'acp'], env)
      } else this.deps.missing(found.searched)
    } finally {
      this.locating = false
    }
  }

  /**
   * Ends the shared daemon every client of this machine uses (`localixd stop`), so the next start
   * is a fresh one. A localixd too old to share one has no `stop`: its failure is only logged, and
   * closing this window's own process (`stop`) is then the whole restart.
   */
  async stopShared(): Promise<void> {
    const found = await this.deps.locate()
    const command = found.found ? found.path : this.fallback?.command
    if (command === undefined) return
    const args = found.found ? ['stop'] : [...(this.fallback?.args ?? []), 'stop']
    const env = await childEnv()
    await new Promise<void>((resolve) => {
      execFile(command, args, { env, timeout: SHARED_STOP_MS }, (error, stdout) => {
        if (error) this.deps.log.warn(`localixd stop: ${error.message}`)
        else this.deps.log.info(stdout.trim() || 'localixd stopped')
        resolve()
      })
    })
  }

  /** What to run while nothing is installed (null: nothing, the missing screen). */
  useFallback(
    fallback: { readonly command: string; readonly args: readonly string[] } | null,
  ): void {
    this.fallback = fallback
  }

  /**
   * Closes its input, asks it to stop (`SIGTERM`) after the grace period and kills it (`SIGKILL`)
   * after the SDK's; resolves when it has ended.
   */
  stop(): Promise<void> {
    this.stdio?.close({ killAfterMs: STOP_GRACE_MS })
    return this.ended
  }

  /**
   * Stops our child first (holding `start()` so handover exits cannot race a respawn), then
   * optionally stops the shared daemon (`localixd stop`) so the caller can feed `retry` cleanly.
   */
  async stopForRestart(stopShared = false): Promise<void> {
    this.held = true
    try {
      await this.stop()
      if (stopShared && !this.disposed) await this.stopShared()
    } finally {
      this.held = false
    }
  }

  /** Permanently shuts down the process on deactivation without emitting `exited` back to the core. */
  dispose(): Promise<void> {
    this.disposed = true
    this.generation += 1
    const stdio = this.stdio
    this.stdio = null
    stdio?.close({ killAfterMs: STOP_GRACE_MS })
    return this.ended
  }

  private launch(path: string, args: readonly string[], env: NodeJS.ProcessEnv): void {
    const gen = ++this.generation
    this.ring.clear()
    this.deps.log.info(`starting ${path} ${args.join(' ')}`)
    let resolveEnded: () => void = NOTHING
    this.ended = new Promise((resolve) => {
      resolveEnded = resolve
    })
    let current: StdioTransport | null = null
    const report = (reason: unknown): void => {
      const end = reason as TransportEnd
      const { code, signal, why, said } = (ENDINGS[end.kind] as (end: TransportEnd) => Ending)(end)
      if (said !== null) this.ring.push(`${said}\n`)
      if (this.stdio === current) this.stdio = null
      this.deps.log.info(`localixd ended: ${why}`)
      if (!this.disposed && gen === this.generation) {
        this.deps.emit({ kind: 'exited', code, signal, stderr: this.ring.text() })
      }
      resolveEnded()
    }
    const stdio = this.spawn(path, args, env, gen)
    if (stdio === null) return report({ kind: 'failed', message: `could not start ${path}` })
    current = stdio
    this.stdio = stdio
    // The end is told after the connection delivered what arrived before it (wire order).
    const connection: { drained: Promise<void> | null } = { drained: null }
    const heard = (reason: unknown): void => {
      void (connection.drained ?? Promise.resolve()).then(() => report(reason))
    }
    connection.drained = this.deps.connect(watched(stdio, heard))
  }

  private spawn(
    path: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    gen: number,
  ): StdioTransport | null {
    try {
      return stdioTransport({
        command: path,
        args,
        env,
        windowsHide: true,
        stderr: (text) => {
          for (const line of this.ring.push(text)) this.deps.log.info(`[localixd] ${line}`)
        },
        onDropped: (count) =>
          this.deps.log.error(`${count} line(s) from localixd over 64 MiB were dropped`),
        onSpawn: () => {
          if (!this.disposed && gen === this.generation) this.deps.emit({ kind: 'spawned' })
        },
      })
    } catch (error) {
      this.deps.log.error(`localixd: ${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }
}
