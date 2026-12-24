/**
 * What happens when localixd speaks another protocol than this host (the core then shows
 * its problem screen): an older daemon of ours is updated at once and started again, an npm one
 * through npm; one installed another way is explained, with "Install Ours" (asked first, since it
 * relinks `~/.local/bin/localixd`); a newer daemon needs a newer host, and the person is sent
 * to the host's own updates. Each version and protocol is handled once a run.
 */
import { LOCALIX_PROTOCOL, OLDEST_DAEMON_PROTOCOL } from '@localix-ai/localixd-sdk'

import type { Log } from '@localix-code/runtime'
import type { DaemonCenter } from '../ports.ts'
import type { Found } from '../find-binary.ts'
import type { DaemonUpdates } from './daemon-updates.ts'
import { foundKind } from './daemon-updates.ts'
import type { DaemonInstaller } from './installer.ts'
import type { ProtocolMove } from './update-policy.ts'
import { protocolMove } from './update-policy.ts'

export interface GuardDeps {
  readonly center: DaemonCenter
  readonly installer: DaemonInstaller
  readonly updates: DaemonUpdates
  readonly locate: () => Promise<Found>
  readonly log: Log
  /** The host's name in what it says ("Localix Code for VS Code"). */
  readonly product: string
  /** Where the host itself is updated: a button each, with what it opens. */
  readonly own: readonly { readonly label: string; readonly open: () => void }[]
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
      `localixd ${version} speaks protocol ${protocol}, ${this.deps.product} ${LOCALIX_PROTOCOL}: ${move}`,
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
        title: `localixd ${version} needs a newer ${this.deps.product}.`,
        detail: null,
        actions: this.deps.own.map(({ label }) => ({ id: label, label })),
      })
      this.deps.own.find(({ label }) => label === choice)?.open()
    },
    foreign: async ({ version, path }) => {
      const choice = await this.deps.center.show({
        kind: 'failed',
        level: 'warning',
        id: `localixd-foreign-${version}`,
        title: `localixd ${version} at ${path} was installed another way and is older than ${this.deps.product} needs. Update it the way you installed it (its own update, or a reinstall), or install ours.`,
        detail: null,
        actions: [{ id: 'ours', label: 'Install Ours' }],
      })
      if (choice === 'ours') await this.deps.installer.installOursAsked()
    },
  }
}
