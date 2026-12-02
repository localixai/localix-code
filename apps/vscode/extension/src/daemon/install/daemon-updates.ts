/**
 * Keeping the found localixd current, asked on events (never a timer, S9): when the daemon greets
 * with a new version, when the window comes to the front (at most every six hours, the time kept
 * across windows), and when it speaks an older protocol. Ours is replaced by the signed download,
 * npm's is updated through npm, any other is left alone; the daemon restarts when no turn runs.
 */
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'

import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import type { Found } from '../find-binary.ts'
import type { DaemonInstaller } from './installer.ts'
import type { InstallKind } from './install-kind.ts'
import { installKind } from './install-kind.ts'
import { updateThroughNpm } from './npm-route.ts'
import { latestRelease } from './download.ts'
import { isNewer } from './release.ts'
import { RestartGate } from './restart-gate.ts'
import { checkDue } from './update-policy.ts'

export interface UpdateDeps {
  readonly log: Log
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

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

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
  private readonly gate: RestartGate

  constructor(private readonly deps: UpdateDeps) {
    this.gate = new RestartGate(() => void this.deps.restart())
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
    void this.throughNpm(path, null).catch((error: unknown) =>
      this.deps.log.warn(`updating localixd through npm: ${describe(error)}`),
    )
  }

  private check(force: boolean): void {
    const current = this.seen
    if (current === null || this.updating) return
    const last = this.deps.memory.get(LAST_CHECK)
    const now = Date.now()
    if (!force && !checkDue(typeof last === 'number' ? last : null, now)) return
    this.updating = true
    void this.deps.memory.update(LAST_CHECK, now).then(undefined, () => undefined)
    void this.update(current)
      .catch((error: unknown) =>
        this.deps.log.warn(`checking for a localixd update: ${describe(error)}`),
      )
      .finally(() => {
        this.updating = false
      })
  }

  private async update(current: string): Promise<void> {
    const found = await foundKind(this.deps.locate)
    const route = found === null ? null : this.byKind[found.kind]
    if (found === null || route === null) return
    const latest = await latestRelease()
    if (latest === null || !isNewer(latest, current)) return
    if (!this.deps.autoInstall()) {
      const choice = await vscode.window.showInformationMessage(
        `localixd ${latest} is available.`,
        'Update',
      )
      if (choice !== 'Update') return
    }
    await route(found.path, latest)
  }

  /** How each kind is updated: ours by the signed download, npm's through npm, others not. */
  private readonly byKind: Readonly<
    Record<InstallKind, ((path: string, latest: string) => Promise<void>) | null>
  > = {
    ours: async (_path, latest) => {
      const installed = await this.deps.installer.download(
        latest,
        vscode.ProgressLocation.Window,
        `Updating localixd to ${latest}`,
      )
      this.updated(installed.version, installed.path)
    },
    npm: (path, latest) => this.throughNpm(path, latest),
    other: null,
  }

  private async throughNpm(path: string, wanted: string | null): Promise<void> {
    const version = wanted ?? (await latestRelease()) ?? 'latest'
    const result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: `Updating localixd through npm` },
      () => updateThroughNpm(path, version, this.deps.log),
    )
    if (result.ok) return this.updated(version, path)
    this.deps.log.error(`npm could not update localixd: ${result.reason}`)
    const choice = await vscode.window.showErrorMessage(
      `npm could not update localixd: ${result.reason}.`,
      'Install Ours',
    )
    if (choice === 'Install Ours') await this.deps.installer.installOursAsked()
  }

  private updated(version: string, path: string): void {
    this.deps.log.info(`localixd ${version} installed at ${path}; it starts when no turn runs`)
    this.gate.want()
    void vscode.window.showInformationMessage(`localixd updated to ${version}.`)
  }
}
