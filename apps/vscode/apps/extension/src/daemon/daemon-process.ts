/**
 * The daemon's process: `localixd acp` started with literal arguments and no shell, its stdout
 * passed on as utf-8 text cut anywhere (`data`), its stderr kept in a ring and streamed to the
 * log, its end reported once (`exited`). Never two processes: a start while one runs or is being
 * found is ignored. It is stopped as ACP's stdio transport has it, by closing its input, and
 * terminated only if it has not ended a few seconds later (one due moment, not a period).
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { execFile, spawn } from 'node:child_process'

import type { HostEvent } from '@localix-acp/core'

import type { Found } from './find-binary.ts'
import { childEnv } from './shell-path.ts'
import { StderrRing } from './stderr-ring.ts'

export interface Log {
  debug(message: string): void
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

export interface DaemonDeps {
  readonly locate: () => Promise<Found>
  readonly emit: (event: HostEvent) => void
  /** No binary was found: the installer decides whether the core hears `missing`. */
  readonly missing: (searched: readonly string[]) => void
  readonly log: Log
}

const STOP_GRACE_MS = 3000
/** `localixd stop` waits up to 30 s for the shared daemon to end; a little more for the call. */
const SHARED_STOP_MS = 35_000
const NOTHING = (): void => undefined

export class DaemonProcess {
  private child: ChildProcessWithoutNullStreams | null = null
  private locating = false
  private ended: Promise<void> = Promise.resolve()
  private readonly ring = new StderrRing()
  /** Run when no binary is found (`npx --yes localixd@<v>`); an installed binary always wins. */
  private fallback: { readonly command: string; readonly args: readonly string[] } | null = null

  constructor(private readonly deps: DaemonDeps) {}

  /** Finds the binary and starts it, unless a process runs or is being found already. */
  async start(): Promise<void> {
    if (this.child !== null || this.locating) {
      this.deps.log.debug('localixd is already running; a second start is ignored')
      return
    }
    this.locating = true
    try {
      const found = await this.deps.locate()
      const env = await childEnv()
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

  /** Writes one wire line; dropped with a warning when no process runs. */
  send(line: string): void {
    if (this.child === null || !this.child.stdin.writable) {
      this.deps.log.warn('localixd is not running; a message to it was dropped')
      return
    }
    this.child.stdin.write(`${line}\n`)
  }

  /** Closes its input, terminates it after a grace period; resolves when it has ended. */
  stop(): Promise<void> {
    const child = this.child
    if (child === null) return this.ended
    child.stdin.end()
    const force = setTimeout(() => child.kill('SIGTERM'), STOP_GRACE_MS)
    return this.ended.then(() => clearTimeout(force))
  }

  private launch(path: string, args: readonly string[], env: NodeJS.ProcessEnv): void {
    this.ring.clear()
    this.deps.log.info(`starting ${path} ${args.join(' ')}`)
    const child = spawn(path, args, { shell: false, windowsHide: true, stdio: 'pipe', env })
    this.child = child
    let resolveEnded: () => void = NOTHING
    this.ended = new Promise((resolve) => {
      resolveEnded = resolve
    })
    let reported = false
    const report = (code: number | null, signal: string | null, why: string): void => {
      if (reported) return
      reported = true
      this.child = null
      this.deps.log.info(`localixd ended: ${why}`)
      this.deps.emit({ kind: 'exited', code, signal, stderr: this.ring.text() })
      resolveEnded()
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.on('spawn', () => this.deps.emit({ kind: 'spawned' }))
    child.stdout.on('data', (chunk: string) => this.deps.emit({ kind: 'data', chunk }))
    child.stderr.on('data', (chunk: string) => {
      for (const line of this.ring.push(chunk)) this.deps.log.info(`[localixd] ${line}`)
    })
    child.stdin.on('error', (error) => this.deps.log.warn(`localixd input: ${error.message}`))
    child.on('error', (error) => {
      this.ring.push(`${error.message}\n`)
      report(null, null, error.message)
    })
    child.on('close', (code, signal) => report(code, signal, `code ${code}, signal ${signal}`))
  }
}
