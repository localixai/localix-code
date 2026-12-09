/**
 * What happens when localixd speaks another protocol than this extension (the core then shows
 * its problem screen): an older daemon of ours is updated at once and started again, an npm one
 * through npm; one installed another way is explained, with "Install Ours" (asked first, since it
 * relinks `~/.local/bin/localixd`); a newer daemon needs a newer extension, and the person is sent
 * to the editor's extension updates. Each version and protocol is handled once a run.
 */
import { LOCALIX_PROTOCOL, OLDEST_DAEMON_PROTOCOL } from '@localix-ai/localixd-sdk'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import type { NativeCenter } from '../../notify/center.ts'
import type { Found } from '../find-binary.ts'
import type { DaemonUpdates } from './daemon-updates.ts'
import { foundKind } from './daemon-updates.ts'
import type { DaemonInstaller } from './installer.ts'
import type { ProtocolMove } from './update-policy.ts'
import { protocolMove } from './update-policy.ts'

export interface GuardDeps {
  readonly center: NativeCenter
  readonly installer: DaemonInstaller
  readonly updates: DaemonUpdates
  readonly locate: () => Promise<Found>
  readonly log: Log
  readonly extensionId: string
}

interface Mismatch {
  readonly version: string
  readonly path: string
}

export class ProtocolGuard {
  private readonly handled = new Set<string>()

  constructor(private readonly deps: GuardDeps) {}

  /** The daemon greeted with a protocol that is not ours. */
  mismatch(version: string, protocol: number): void {
    const key = `${version}/${protocol}`
    if (this.handled.has(key)) return
    this.handled.add(key)
    void this.decide(version, protocol).catch((error: unknown) =>
      this.deps.log.warn(`handling localixd's protocol: ${String(error)}`),
    )
  }

  private async decide(version: string, protocol: number): Promise<void> {
    const found = await foundKind(this.deps.locate)
    const move = protocolMove(
      protocol,
      LOCALIX_PROTOCOL,
      OLDEST_DAEMON_PROTOCOL,
      found?.kind ?? 'ours',
    )
    this.deps.log.warn(
      `localixd ${version} speaks protocol ${protocol}, this extension ${LOCALIX_PROTOCOL}: ${move}`,
    )
    await this.moves[move]({ version, path: found?.path ?? '' })
  }

  private readonly moves: Readonly<Record<ProtocolMove, (mismatch: Mismatch) => Promise<void>>> = {
    none: () => Promise.resolve(),
    update: () => {
      this.deps.installer.updateForProtocol()
      return Promise.resolve()
    },
    npm: ({ path }) => {
      this.deps.updates.npmForProtocol(path)
      return Promise.resolve()
    },
    client: async ({ version }) => {
      const choice = await this.deps.center.show({
        kind: 'failed',
        level: 'error',
        id: `localixd-newer-${version}`,
        title: `localixd ${version} needs a newer Localix Code for VS Code.`,
        detail: null,
        actions: [
          { id: 'check', label: 'Check for Extension Updates' },
          { id: 'show', label: 'Show Extension' },
        ],
      })
      if (choice === 'check') {
        await vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates')
      }
      if (choice === 'show') {
        await vscode.commands.executeCommand('extension.open', this.deps.extensionId)
      }
    },
    foreign: async ({ version, path }) => {
      const choice = await this.deps.center.show({
        kind: 'failed',
        level: 'warning',
        id: `localixd-foreign-${version}`,
        title: `localixd ${version} at ${path} was installed another way and is older than this extension needs. Update it the way you installed it (its own update, or a reinstall), or install ours.`,
        detail: null,
        actions: [{ id: 'ours', label: 'Install Ours' }],
      })
      if (choice === 'ours') await this.deps.installer.installOursAsked()
    },
  }
}
