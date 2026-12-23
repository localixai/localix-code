/**
 * The daemon's process, its connection (the SDK's, over the process's stdio) and what keeps it
 * there: the installer (which hears first when no binary is found, and may run it through npx
 * meanwhile), the updates (asked when the daemon greets and when the window comes to the front)
 * and the protocol guard.
 */
import { fields, string } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import { DaemonLink, HostNotes } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { DaemonProcess } from './daemon/daemon-process.ts'
import type { Found } from './daemon/find-binary.ts'
import { DaemonUpdates } from './daemon/install/daemon-updates.ts'
import { DaemonInstaller } from './daemon/install/installer.ts'
import { ProtocolGuard } from './daemon/install/protocol-guard.ts'
import { locateDaemon } from './daemon/locate.ts'
import type { NativeCenter } from './notify/center.ts'
import type { SafeLog } from './safe-log.ts'
import type { ViewHub } from './webview/view-hub.ts'

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('localix')
const autoInstall = (): boolean => config().get('autoInstall', true)
/** The daemon's binary: the setting's path, else where it is installed. */
export const locate = (): Promise<Found> => locateDaemon(config().get('daemonPath', ''))

const pkg = fields({ version: string })

/** What the extension calls itself to localixd: its title is what an agent is told to open when
 * a tool of the editor's is called with the editor closed. */
export const clientInfo = (
  context: vscode.ExtensionContext,
): { readonly name: string; readonly title: string; readonly version: string } => ({
  name: 'localix.code',
  title: 'Localix Code for VS Code',
  version: clientVersion(context),
})

/** This extension's version, as its manifest says it. */
export const clientVersion = (context: vscode.ExtensionContext): string =>
  pkg(context.extension.packageJSON)?.version ?? '0.0.0'

export interface DaemonParts {
  readonly daemon: DaemonProcess
  readonly link: DaemonLink
  /** What the host hears from localixd itself: files changed, a connection made. */
  readonly notes: HostNotes
  readonly installer: DaemonInstaller
  readonly updates: DaemonUpdates
  readonly guard: ProtocolGuard
}

export function daemonParts(deps: {
  readonly context: vscode.ExtensionContext
  readonly hub: ViewHub
  readonly feed: (event: HostEvent) => void
  readonly log: SafeLog
  readonly center: NativeCenter
}): DaemonParts {
  const { context, hub, feed, log, center } = deps
  const client = clientInfo(context)
  const notes = new HostNotes()
  const link = new DaemonLink({ feed, log, client, notes })
  const installer = new DaemonInstaller({
    log,
    center,
    locate,
    autoInstall,
    setup: (current) => hub.postFromCore(null, { type: 'setup', step: current }),
    retry: () => feed({ kind: 'retry' }),
    missing: (searched) => feed({ kind: 'missing', searched }),
    unsupported: (system, systems) => feed({ kind: 'unsupported', system, systems }),
    useFallback: (fallback) => daemon.useFallback(fallback),
    newest: () => feed({ kind: 'newest' }),
  })
  const daemon = new DaemonProcess({
    locate,
    emit: feed,
    connect: (transport) => link.open(transport),
    missing: (searched) => installer.onMissing(searched),
    log,
  })
  const updates = new DaemonUpdates({
    log,
    center,
    installer,
    autoInstall,
    locate,
    memory: context.globalState,
    restart: async () => {
      await daemon.stopForRestart(false)
      feed({ kind: 'retry' })
    },
  })
  const guard = new ProtocolGuard({
    center,
    installer,
    updates,
    locate,
    log,
    extensionId: context.extension.id,
  })
  context.subscriptions.push(
    { dispose: () => updates.dispose() },
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) {
        feed({ kind: 'wake' })
        updates.focused()
      }
    }),
  )
  return { daemon, link, notes, installer, updates, guard }
}
