/**
 * Keeping the found localixd current, asked on events (never a timer, S9): when the daemon greets
 * with a new version, when the window comes to the front (at most every six hours, the time kept
 * across windows), and when it speaks an older protocol. Ours is replaced by the signed download,
 * npm's is updated through npm, any other is left alone; the daemon restarts when no turn runs.
 * One that speaks an older protocol is never updated to a version older than this extension needs.
 */
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'

import { DAEMON_VERSION } from '@localix-ai/localixd-sdk'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import type { NativeCenter } from '../../notify/center.ts'
import type { Found } from '../find-binary.ts'
import type { DaemonInstaller } from './installer.ts'
import type { InstallKind } from './install-kind.ts'
import { installKind } from './install-kind.ts'
import { updateThroughNpm } from './npm-route.ts'
import { latestRelease } from './download.ts'
import { isNewer } from './release.ts'
import { RestartGate } from './restart-gate.ts'
import { checkDue, installTarget } from './update-policy.ts'

export interface UpdateDeps {
  readonly log: Log
  readonly center: NativeCenter
  readonly installer: DaemonInstaller
  readonly autoInstall: () => boolean
  readonly locate: () => Promise<Found>
  /** Stops and starts the daemon (the restart command's path). */
  readonly restart: () => Promise<void>
  readonly memory: {
    get(key: string): unknown
    update(key: string, value: unknown): Thenable<void>
  }
}

const LAST_CHECK = 'localix.lastDaemonCheck'

/** Where an update's progress shows: a notification for one the person asked for, else the status bar. */
const where = (asked: boolean): vscode.ProgressLocation =>
  asked ? vscode.ProgressLocation.Notification : vscode.ProgressLocation.Window

/** The found daemon's path and how it was installed; null when none is found. */
export async function foundKind(
  locate: () => Promise<Found>,
): Promise<{ readonly path: string; readonly kind: InstallKind } | null> {
  const found = await locate()
  if (!found.found) return null
  const real = await realpath(found.path).catch(() => found.path)
  return { path: found.path, kind: installKind(real, homedir()) }
}

export class DaemonUpdates {
  private seen: string | null = null
  private updating = false
  private disposed = false
  private readonly gate: RestartGate

  constructor(private readonly deps: UpdateDeps) {
    this.gate = new RestartGate(() => void this.deps.restart())
  }

  /** Stops future checks and pending idle restarts when the extension deactivates. */
  dispose(): void {
    this.disposed = true
    this.gate.dispose()
  }

  /** The status bar's running count: an update waiting for its restart watches it. */
  status(running: number): void {
    this.gate.status(running)
  }

  /** How many turns run now: the restart command asks before it stops them. */
  running(): number {
    return this.gate.runningNow()
  }

  /** The daemon greeted with its version: check now if it changed, else if a check is due. */
  daemonReady(version: string): void {
    if (version === this.seen) return
    const changed = this.seen !== null
    this.seen = version
    this.check(changed)
  }

  /** The window came to the front: check if one is due. */
  focused(): void {
    this.check(false)
  }

  /** An npm-installed daemon speaks an older protocol: update it through npm now. */
  npmForProtocol(path: string): void {
    if (this.disposed || this.updating) return
    this.updating = true
    void this.throughNpm(path, null)
      .catch((error: unknown) =>
        this.deps.log.warn(`updating localixd through npm: ${describeError(error)}`),
      )
      .finally(() => {
        this.updating = false
      })
  }

  private check(force: boolean): void {
    const current = this.seen
    if (this.disposed || current === null || this.updating) return
    const last = this.deps.memory.get(LAST_CHECK)
    const now = Date.now()
    if (!force && !checkDue(typeof last === 'number' ? last : null, now)) return
    this.updating = true
    void this.update(current)
      .catch((error: unknown) =>
        this.deps.log.warn(`checking for a localixd update: ${describeError(error)}`),
      )
      .finally(() => {
        this.updating = false
      })
  }

  private async update(current: string): Promise<void> {
    const found = await foundKind(this.deps.locate)
    const route = found === null ? null : this.byKind[found.kind]
    if (this.disposed || found === null || route === null) return
    const latest = await latestRelease()
    if (this.disposed || latest === null) return
    // Stamp only once the release lookup succeeded so offline checks retry on the next focus.
    void this.deps.memory.update(LAST_CHECK, Date.now()).then(undefined, () => undefined)
    if (!isNewer(latest, current)) return
    // An update the person asked for (the button) is a notification with its progress; one that
    // went by itself is quiet work in the status bar.
    let asked = false
    if (!this.deps.autoInstall()) {
      const choice = await this.deps.center.show({
        kind: 'attention',
        id: `localixd-update-${latest}`,
        title: `localixd ${latest} is available.`,
        detail: null,
        count: 1,
        actions: [{ id: 'update', label: 'Update' }],
      })
      if (this.disposed || choice !== 'update') return
      asked = true
    }
    await route(found.path, latest, asked)
  }

  /** How each kind is updated: ours by the signed download, npm's through npm, others not. */
  private readonly byKind: Readonly<
    Record<InstallKind, ((path: string, latest: string, asked: boolean) => Promise<void>) | null>
  > = {
    ours: async (_path, latest, asked) => {
      const installed = await this.deps.installer.download(
        latest,
        where(asked),
        `Updating localixd to ${latest}`,
      )
      this.updated(installed.version, installed.path, asked)
    },
    npm: (path, latest, asked) => this.throughNpm(path, latest, asked),
    other: null,
  }

  private async throughNpm(path: string, wanted: string | null, asked = true): Promise<void> {
    const version = wanted ?? installTarget(await latestRelease().catch(() => null), DAEMON_VERSION)
    const result = await this.deps.center.work(
      {
        kind: 'progress',
        id: 'localixd-update',
        title: 'Updating localixd through npm',
        detail: null,
        share: null,
        cancellable: false,
        actions: [],
      },
      () => updateThroughNpm(path, version, this.deps.log),
      { location: where(asked) },
    )
    if (result.ok) return this.updated(version, path, asked)
    this.deps.log.error(`npm could not update localixd: ${result.reason}`)
    const choice = await this.deps.center.show({
      kind: 'failed',
      level: 'error',
      id: 'localixd-update',
      title: 'npm could not update localixd',
      detail: result.reason,
      actions: [
        { id: 'retry', label: 'Retry' },
        { id: 'ours', label: 'Install Ours' },
      ],
    })
    if (choice === 'retry') await this.throughNpm(path, wanted, true)
    if (choice === 'ours') await this.deps.installer.installOursAsked()
  }

  /** An update that went by itself is only logged; the status bar showed it, and the daemon restarts when idle. */
  private updated(version: string, path: string, asked: boolean): void {
    if (this.disposed) return
    this.deps.log.info(`localixd ${version} installed at ${path}; it starts when no turn runs`)
    this.gate.want()
    if (!asked) return
    void this.deps.center.show({
      kind: 'done',
      id: `localixd-updated-${version}`,
      title: `localixd updated to ${version}.`,
      detail: null,
      actions: [],
    })
  }
}
