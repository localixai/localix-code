/**
 * localixd installed by the extension (`localix.autoInstall`, on by default): when none is found
 * it is installed at once under a cancellable "Installing localixd…" notification, then started.
 * With the setting off, a missing daemon shows the Install button and a notification asking once.
 * A failed install is shown with Retry and the terminal install; when nothing is installed and
 * `npx` is there, the daemon runs through npx meanwhile (never in place of an installed one, of a
 * release that failed its check, or of an install the person cancelled: `Refused`).
 * A release with no build for this system is neither: the pages say where localixd runs, once,
 * and nothing is run or retried (the next window's start reads the release again).
 * An install brings the latest release, never older than the SDK's `DAEMON_VERSION`, the daemon
 * whose contract this extension is built on (`installTarget`). Where a localixd is found (one too
 * old for this client), it goes ahead only when that is newer than it: the same version would
 * speak the same protocol, so the pages are told there is nothing newer instead (the core's
 * `newest`). Each install ends with the
 * placed program's `browsers`, whose failure is logged. Updates are `daemon-updates.ts`'s.
 */
import { homedir } from 'node:os'

import { DAEMON_VERSION } from '@localix-ai/localixd-sdk'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import type { NativeCenter } from '../../notify/center.ts'
import type { Found } from '../find-binary.ts'
import type { ToolCommand } from '../tool-command.ts'
import { installedVersion, nodePorts } from './node-ports.ts'
import { latestRelease } from './download.ts'
import { npxRunner } from './npm-route.ts'
import { linkOf } from './placement.ts'
import { isNewer } from './release.ts'
import type { Installed } from './run-install.ts'
import { NoBuild, Refused, runInstall } from './run-install.ts'
import { installInTerminal } from './terminal.ts'
import { installTarget } from './update-policy.ts'

export interface InstallerDeps {
  readonly log: Log
  /** Progress, failures and questions on the editor's own surfaces. */
  readonly center: NativeCenter
  readonly autoInstall: () => boolean
  /** Starts the daemon again (the core's `retry`). */
  readonly retry: () => void
  /** Shows the missing screen (the core's `missing`). */
  readonly missing: (searched: readonly string[]) => void
  /** Shows that the release has no build for `system`, only for `systems` (the core's `unsupported`). */
  readonly unsupported: (system: string, systems: readonly string[]) => void
  readonly locate: () => Promise<Found>
  /** Each install step for the pages ("Setting up localixd…"); null when done or failed. */
  readonly setup: (step: string | null) => void
  /** What to run while nothing is installed (npx), or null to run nothing. */
  readonly useFallback: (fallback: ToolCommand | null) => void
  /** No release is newer than the daemon that is too old (the core's `newest`). */
  readonly newest: () => void
}

export class DaemonInstaller {
  private tried = false
  private asked = false
  private npxShown = false
  /** The release this run read has no build for this system: said again on every start. */
  private noBuild: NoBuild | null = null

  constructor(private readonly deps: InstallerDeps) {}

  /** No daemon was found: install it (once a run, automatically), or show why and ask. */
  onMissing(searched: readonly string[]): void {
    if (this.noBuild !== null)
      return this.deps.unsupported(this.noBuild.system, this.noBuild.systems)
    if (this.deps.autoInstall() && !this.tried) {
      this.tried = true
      void this.install('Installing localixd…', searched)
      return
    }
    this.deps.missing(searched)
    if (this.asked || this.deps.autoInstall()) return
    this.asked = true
    void this.deps.center
      .show({
        kind: 'attention',
        id: 'localixd-install-ask',
        title: 'Localix needs localixd, the local daemon that runs your agents. Install it?',
        detail: null,
        count: 1,
        actions: [
          { id: 'install', label: 'Install' },
          { id: 'later', label: 'Not now' },
        ],
      })
      .then((choice) => {
        if (choice === 'install') void this.install('Installing localixd…', searched)
      })
  }

  /** The person asked (the screen's button, the command): their click is the consent. */
  installNow(): void {
    void this.install('Installing localixd…', [])
  }

  /** Installs the latest of ours for a daemon that speaks an older protocol, then starts it. */
  updateForProtocol(): void {
    void this.install('Updating localixd to work with this version of Localix Code', [])
  }

  private async install(title: string, searched: readonly string[]): Promise<void> {
    const version = await this.targetOverFound()
    if (version === null) return
    try {
      const installed = await this.download(version, vscode.ProgressLocation.Notification, title)
      this.deps.log.info(`localixd ${installed.version} installed: ${installed.path}`)
      this.noBuild = null
      this.deps.useFallback(null)
      this.deps.retry()
    } catch (error) {
      await this.failed(error, { searched, version })
    }
  }

  /**
   * The localixd an install brings (`installTarget`: the latest release, never older than the
   * SDK's `DAEMON_VERSION`), or null when it would bring nothing newer than the one found, which
   * is then said. A copy found that says no version is replaced.
   */
  private async targetOverFound(): Promise<string | null> {
    const latest = await latestRelease().catch(() => null)
    const target = installTarget(latest, DAEMON_VERSION)
    const found = await this.deps.locate()
    const have = found.found ? await installedVersion(found.path) : null
    if (have === null || isNewer(target, have)) return target
    this.deps.log.warn(
      `localixd ${have} is found and the newest to install is ${target}: nothing newer to install`,
    )
    this.deps.newest()
    return null
  }

  /**
   * The signed download of `version`, placed, under a progress of the editor's own: a notification
   * with its share and a Cancel (`location`: the status bar's window for quiet background work).
   */
  download(version: string, location: vscode.ProgressLocation, title: string): Promise<Installed> {
    const event = {
      kind: 'progress',
      id: 'localixd-install',
      title,
      detail: null,
      share: 0,
      cancellable: true,
      actions: [],
    } as const
    return Promise.resolve(
      this.deps.center.work(
        event,
        async (progress, token) => {
          const abort = new AbortController()
          const linked = token.onCancellationRequested(() => abort.abort())
          this.deps.setup(title)
          const report = (message: string, share: number): void => {
            progress(share, message)
            this.deps.setup(message)
          }
          try {
            const work = await nodePorts(abort.signal, report)
            try {
              return this.browsersLogged(await runInstall(work.ports, version))
            } finally {
              await work.dispose()
            }
          } catch (error) {
            throw abort.signal.aborted
              ? new Refused('cancelled: nothing was installed', { cause: error })
              : error
          } finally {
            linked.dispose()
            this.deps.setup(null)
          }
        },
        { location },
      ),
    )
  }

  /** `installed`, its `browsers` failure logged: Localix Code for Chrome cannot start it. */
  private browsersLogged(installed: Installed): Installed {
    if (installed.browsers !== null)
      this.deps.log.warn(
        `localixd ${installed.version}: the browsers cannot start it (${installed.browsers}); a localixd older than its browsers command does not know it`,
      )
    return installed
  }

  /** Asks, then installs ours and points `localix.daemonPath` at its link (relinking it). */
  async installOursAsked(): Promise<void> {
    const link = linkOf(homedir())
    const confirm = await vscode.window.showWarningMessage(
      `Install localixd into ~/.localixd and point ${link} at it?`,
      {
        modal: true,
        detail:
          'localix.daemonPath is set to it, so the extension starts that one even when another localixd comes first on your PATH.',
      },
      'Install',
    )
    if (confirm !== 'Install') return
    await vscode.workspace
      .getConfiguration('localix')
      .update('daemonPath', link, vscode.ConfigurationTarget.Global)
    this.installNow()
  }

  /**
   * What follows an install that failed: nothing where a localixd is found by now, the word that
   * this system has no build where the release has none (npm's packages are built from the same
   * release, so npx would only fetch one that cannot start), else npx, where it is there, with the
   * `version` the install was to bring. False when nothing did, and the failure is to be shown.
   */
  private async goesOn(noBuild: NoBuild | null, version: string): Promise<boolean> {
    if ((await this.deps.locate()).found) return false
    if (noBuild !== null) {
      this.notPublished(noBuild)
      return true
    }
    const npx = await npxRunner(version)
    if (npx !== null) this.runNpx(npx)
    return npx !== null
  }

  private runNpx(runner: ToolCommand): void {
    this.deps.log.info(`running localixd through ${runner.command} ${runner.args.join(' ')}`)
    this.deps.useFallback(runner)
    this.deps.retry()
    if (this.npxShown) return
    this.npxShown = true
    void this.deps.center
      .show({
        kind: 'done',
        id: 'localixd-npx',
        title: 'Running localixd through npx (not installed).',
        detail: null,
        actions: [{ id: 'install', label: 'Install' }],
      })
      .then((pick) => {
        if (pick === 'install') this.installNow()
      })
  }

  /** The release has no build here: the pages say so, and nothing runs or retries. */
  private notPublished(noBuild: NoBuild): void {
    this.noBuild = noBuild
    this.deps.useFallback(null)
    this.deps.unsupported(noBuild.system, noBuild.systems)
  }

  private async failed(
    error: unknown,
    { searched, version }: { readonly searched: readonly string[]; readonly version: string },
  ): Promise<void> {
    const reason = describeError(error)
    const noBuild = error instanceof NoBuild ? error : null
    if (noBuild === null) this.deps.log.error(`installing localixd: ${reason}`)
    else this.deps.log.info(`installing localixd: ${reason}`)
    // A command npx was given before is not run by the next start either.
    if (error instanceof Refused) this.deps.useFallback(null)
    else if (await this.goesOn(noBuild, version).catch(() => false)) return
    this.deps.missing(searched)
    void this.deps.center
      .show({
        kind: 'failed',
        level: 'error',
        id: 'localixd-install',
        title: 'localixd could not be installed',
        detail: reason,
        actions: [
          { id: 'retry', label: 'Retry' },
          { id: 'terminal', label: 'Install from a Terminal' },
        ],
      })
      .then((choice) => {
        if (choice === 'retry') this.installNow()
        if (choice === 'terminal') void installInTerminal(() => this.deps.retry())
      })
  }
}
