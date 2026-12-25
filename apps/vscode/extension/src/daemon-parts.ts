/**
 * The daemon's process, its connection (the SDK's, over the process's stdio) and what keeps it
 * there: the installer (which hears first when no binary is found, and may run it through npx
 * meanwhile), the updates (asked when the daemon greets and when the window comes to the front)
 * and the protocol guard.
 */
import { fields, string } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import type { DaemonCenter, Found } from '@localix-code/local-daemon'
import {
  DaemonInstaller,
  DaemonProcess,
  DaemonUpdates,
  locateDaemon,
  ProtocolGuard,
} from '@localix-code/local-daemon'
import { DaemonLink, HostNotes } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { installInTerminal } from './install-terminal.ts'
import type { NativeCenter } from './notify/center.ts'
import type { SafeLog } from './safe-log.ts'
import type { ViewHub } from './webview/view-hub.ts'

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('localix')
const autoInstall = (): boolean => config().get('autoInstall', true)
/** The daemon's binary: the setting's path, else where it is installed. */
export const locate = (): Promise<Found> => locateDaemon(config().get('daemonPath', ''))

const pkg = fields({ version: string })

/** This product's name, as an agent and the person are told it. */
const PRODUCT = 'Localix Code for VS Code'

/**
 * What the install and the updates say, on VS Code's surfaces: work the person asked for is a
 * notification with a Cancel, work that went by itself is the status bar's.
 */
const daemonCenter = (center: NativeCenter): DaemonCenter => ({
  show: (event) => center.show(event),
  work: async (event, task, { quiet }) =>
    center.work(
      event,
      async (report, token) => {
        const abort = new AbortController()
        const linked = token.onCancellationRequested(() => abort.abort())
        try {
          return await task(report, abort.signal)
        } finally {
          linked.dispose()
        }
      },
      {
        location: quiet ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
      },
    ),
})

/** Asks to install ours in place of the one found, and points `localix.daemonPath` at `link`. */
async function takeOurs(link: string): Promise<boolean> {
  const confirm = await vscode.window.showWarningMessage(
    `Install localixd into ~/.localixd and point ${link} at it?`,
    {
      modal: true,
      detail:
        'localix.daemonPath is set to it, so the extension starts that one even when another localixd comes first on your PATH.',
    },
    'Install',
  )
  if (confirm !== 'Install') return false
  await config().update('daemonPath', link, vscode.ConfigurationTarget.Global)
  return true
}

/** Where this extension is updated, for a localixd newer than it. */
const ownUpdates = (extensionId: string) => [
  {
    label: 'Check for Extension Updates',
    open: () => void vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates'),
  },
  {
    label: 'Show Extension',
    open: () => void vscode.commands.executeCommand('extension.open', extensionId),
  },
]

/** What the extension calls itself to localixd: its title is what an agent is told to open when
 * a tool of the editor's is called with the editor closed. */
export const clientInfo = (
  context: vscode.ExtensionContext,
): { readonly name: string; readonly title: string; readonly version: string } => ({
  name: 'localix.code',
  title: PRODUCT,
  version: clientVersion(context),
})

/** This extension's version, as its manifest says it. */
export const clientVersion = (context: vscode.ExtensionContext): string =>
  pkg(context.extension.packageJSON)?.version ?? '0.0.0'

/** The person is back at the editor: a daemon not heard for a while is asked whether it is alive. */
export const BACK: HostEvent = {
  kind: 'presence',
  shown: true,
  online: true,
  away: 0,
  moved: false,
}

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
  const { context, hub, feed, log } = deps
  const center = daemonCenter(deps.center)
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
    takeOurs,
    inTerminal: () => void installInTerminal(() => feed({ kind: 'retry' })),
    product: PRODUCT,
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
    product: PRODUCT,
    own: ownUpdates(context.extension.id),
  })
  context.subscriptions.push(
    { dispose: () => updates.dispose() },
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) {
        feed(BACK)
        updates.focused()
      }
    }),
  )
  return { daemon, link, notes, installer, updates, guard }
}
