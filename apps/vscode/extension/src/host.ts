/**
 * The host: every adapter wired to the core. Events from the daemon's process, the pages, the
 * settings and the workspace go through one loop into `step`; its effects come back through the
 * effect table to the adapter that owns each. What commands need is the `Chat` it returns.
 */
import { readFile } from 'node:fs/promises'

import type { HostEvent } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { SessionId, ViewId, ViewState } from '@localix-code/contracts'
import { decodeIntent, viewId } from '@localix-code/contracts'
import type { DaemonLink } from '@localix-code/runtime'
import { createLoop, effectHandlers, runEffect } from '@localix-code/runtime'
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'
import * as vscode from 'vscode'

import type { Chat } from './chat.ts'
import type { CommandDeps } from './commands/register.ts'
import type { DaemonProcess } from './daemon/daemon-process.ts'
import { daemonOnce } from './commit/daemon-once.ts'
import { startEditorMcp } from './mcp/editor-mcp.ts'
import { vscodeWindow } from './mcp/window-host.ts'
import { clientVersion, daemonParts, locate } from './daemon-parts.ts'
import type { DaemonUpdates } from './daemon/install/daemon-updates.ts'
import type { DaemonInstaller } from './daemon/install/installer.ts'
import type { ProtocolGuard } from './daemon/install/protocol-guard.ts'
import { announceUpdate } from './whats-new.ts'
import { DiffView, diffPorts } from './diff/diff-view.ts'
import { DueTimer } from './due-timer.ts'
import type { EditorFeatures } from './editor-features.ts'
import { editorFeatures } from './editor-features.ts'
import { writeIfUnchanged } from './edits/write-file.ts'
import { chatPlacement, modelListsOf, pagePorts, titlesOf } from './host-parts.ts'
import type { ModelLists } from './settings/model-lists.ts'
import { hostIntents } from './host-intents.ts'
import type { HostIntents, IntentHandlers } from '@localix-code/runtime'
import { hostAbilities, intentHandlers, routeIntent } from '@localix-code/runtime'
import { editorOwn } from './own-keys.ts'
import { notify } from './notify.ts'
import { decodePersisted, PERSISTED_KEY } from './persisted.ts'
import type { SafeLog } from './safe-log.ts'
import { describeError } from '@localix-code/runtime'
import { createStatusBar } from './status/status-bar.ts'
import { ChatPages } from './webview/chat-pages.ts'
import { ViewHub } from './webview/view-hub.ts'
import { readSettings } from './workspace-info.ts'
import { WorkspaceWatch } from './context/workspace-watch.ts'

const FOCUS_COMMAND = 'localix.focus'
/** The view the host's own intents come from, none of them a page's (the stars carried over). */
const HOST_VIEW = viewId('host') as ViewId

interface Parts {
  readonly hub: ViewHub
  readonly pages: ChatPages
  readonly daemon: DaemonProcess
  readonly updates: DaemonUpdates
  readonly timer: DueTimer
  readonly log: SafeLog
  readonly feed: (event: HostEvent) => void
}

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('localix')
const openSettings = () =>
  vscode.commands.executeCommand('workbench.action.openSettings', 'localix.')

/** The daemon is shared by every window: restarting it stops the turns running in any of them. */
async function restartAllowed(running: number): Promise<boolean> {
  if (running === 0) return true
  const chats = running === 1 ? '1 chat is' : `${running} chats are`
  const picked = await vscode.window.showWarningMessage(
    `${chats} running. Restarting localixd stops them, in every window.`,
    { modal: true },
    'Restart',
  )
  return picked === 'Restart'
}

function chatOf(parts: Parts): Chat {
  const { hub, pages, daemon, updates, timer, log, feed } = parts
  const toVisible = async (messages: Parameters<ViewHub['postFromHost']>[1][]): Promise<void> => {
    const view = pages.visibleChat()
    await pages.revealChat(view)
    for (const message of messages) hub.postFromHost(view, message)
  }
  return {
    reveal: (route) => toVisible(route === null ? [] : [{ type: 'route', route }]),
    focus: () => toVisible([{ type: 'focus' }]),
    insert: (prompt) => toVisible([{ type: 'insert', parts: prompt }, { type: 'focus' }]),
    openInEditor: (route) => void pages.openPanel(route),
    restart: async () => {
      if (!(await restartAllowed(updates.running()))) return
      await daemon.stopShared()
      await daemon.stop()
      feed({ kind: 'retry' })
    },
    showLogs: () => log.show(),
    openSettings,
    dispose: async () => {
      timer.clear()
      await daemon.stop()
    },
  }
}

function subscribe(parts: {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly features: EditorFeatures
  readonly models: { readonly lists: ModelLists; changed: () => void }
  readonly log: SafeLog
}): WorkspaceWatch {
  const { context, feed, features, models, log } = parts
  const settings = (): void => {
    const read = readSettings(config(), models.lists.recent())
    features.settings(read)
    feed({ kind: 'settings', settings: read })
  }
  const watch = new WorkspaceWatch((workspace) => feed({ kind: 'workspace', workspace }), log)
  models.changed = settings
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration('localix')) settings()
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => watch.publish()),
    watch,
  )
  settings()
  watch.start()
  return watch
}

interface Adapters {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly hub: ViewHub
  readonly daemon: DaemonProcess
  readonly link: DaemonLink
  readonly timer: DueTimer
  readonly log: SafeLog
  readonly features: EditorFeatures
  readonly installer: DaemonInstaller
  readonly guard: ProtocolGuard
  readonly updates: DaemonUpdates
  readonly openSession: (session: SessionId | null) => void
  /** localixd answered and speaks our protocol: what waited for it goes now. */
  readonly ready: () => void
}

/** After each post: a daemon that greeted may want an update; one that speaks another protocol, a fix. */
function watchDaemon(connection: ViewState['connection'], adapters: Adapters): void {
  const { updates, guard } = adapters
  const { daemon } = connection
  if (daemon === null) return
  if (connection.phase === 'ready') {
    updates.daemonReady(daemon.version)
    adapters.ready()
  } else if (daemon.protocol !== LOCALIX_PROTOCOL) guard.mismatch(daemon.version, daemon.protocol)
}

function effectTable(adapters: Adapters, diff: DiffView): ReturnType<typeof effectHandlers> {
  const { context, feed, hub, daemon, link, timer, log, features } = adapters
  const status = createStatusBar(
    FOCUS_COMMAND,
    () => features.decorations.viewState(),
    clientVersion(context),
  )
  context.subscriptions.push(status.item)
  return effectHandlers({
    feed,
    daemon,
    link,
    post: (view, message) => {
      features.decorations.observe(message)
      watchDaemon(features.decorations.viewState().connection, adapters)
      hub.postFromCore(view, message)
    },
    timer: (at) => timer.set(at),
    ...diffPorts(diff),
    read: (path) => readFile(path, 'utf8'),
    write: writeIfUnchanged,
    notify: (level, text, session) => notify(level, text, session, adapters.openSession),
    status: (view) => {
      status.show(view)
      adapters.updates.status(view.running)
    },
    persist: (persisted) => void context.workspaceState.update(PERSISTED_KEY, persisted),
    log,
  })
}

function pagesOf(
  context: vscode.ExtensionContext,
  hub: ViewHub,
  route: {
    intents: IntentHandlers | null
    readonly log: SafeLog
    readonly feed: (event: HostEvent) => void
  },
): ChatPages {
  return new ChatPages(context.extensionUri, hub, {
    message: (view, raw) => {
      const intent = decodeIntent(raw)
      if (intent === null) route.log.warn('a page sent a message that is not an intent; dropped')
      else if (route.intents !== null) {
        hub.fromPage(view, intent)
        routeIntent(route.intents, view, intent)
      }
    },
    closed: (view, returns) => route.feed({ kind: 'view.closed', view, returns }),
  })
}

/** The editor's own answers to its pages' intents, over the parts `startHost` made. */
function editorAnswers(parts: {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly hub: ViewHub
  readonly pages: ReturnType<typeof pagesOf>
  readonly log: SafeLog
  readonly chat: ReturnType<typeof chatOf>
  readonly features: ReturnType<typeof editorFeatures>
  readonly icons: ReturnType<typeof pagePorts>['icons']
  readonly picks: ReturnType<typeof pagePorts>['picks']
  readonly installer: ReturnType<typeof daemonParts>['installer']
}): HostIntents {
  const { context, feed, hub, pages, log, chat, features, icons, picks, installer } = parts
  return hostIntents({
    feed,
    hub,
    pages,
    log,
    openSettings,
    showLogs: () => chat.showLogs(),
    queries: features.queries,
    search: features.search,
    links: features.links,
    readers: features.readers,
    editor: () => features.editor.message(),
    icons: (view) => icons.send(view),
    pick: (view, intent) => picks.pick(view, intent),
    install: () => installer.installNow(),
    repositories: () => features.git.repositories(),
    extensionId: context.extension.id,
  })
}

export function startHost(context: vscode.ExtensionContext, log: SafeLog): CommandDeps {
  const queue: { feed: (event: HostEvent) => void } = { feed: () => undefined }
  const feed = (event: HostEvent): void => queue.feed(event)
  const hub = new ViewHub()
  const diff = new DiffView()
  const parts = daemonParts(context, hub, feed, log)
  const { daemon, installer, updates } = parts
  const timer = new DueTimer(() => feed({ kind: 'due' }))
  const features = editorFeatures({
    log,
    broadcast: (message) => hub.postFromCore(null, message),
    answer: (view, message) => hub.postFromHost(view, message),
  })
  const route: { intents: IntentHandlers | null; log: SafeLog; feed: typeof feed } = {
    intents: null,
    log,
    feed,
  }
  const pages = pagesOf(context, hub, route)
  const { picks, icons } = pagePorts({ context, hub, pages, features, feed, log })
  const models = modelListsOf(context, features, log)
  chatPlacement({ context, log, pages })
  titlesOf({ context, hub, pages, features, feed })
  const chat = chatOf({ hub, pages, daemon, updates, timer, log, feed })
  const openSession = (session: SessionId | null): void =>
    void chat.reveal(session === null ? null : { kind: 'session', session })
  // The stars this extension kept before localixd kept them go there, on its first answer.
  const star = (value: string): void =>
    feed({ kind: 'intent', view: HOST_VIEW, intent: { type: 'model.favorite', value, on: true } })
  const ready = (): void => models.lists.carryFavorites(star)
  const handlers = effectTable(
    { context, feed, hub, ...parts, timer, log, features, openSession, ready },
    diff,
  )
  const loop = createLoop({
    step,
    run: (effect) => runEffect(handlers, effect),
    clock: Date.now,
    onError: (effect, error) => log.error(`carrying out ${effect.kind}: ${describeError(error)}`),
  })
  queue.feed = (event) => loop.feed(event)
  const own = { context, feed, hub, pages, log, chat, features, icons, picks, installer }
  const answers = editorAnswers(own)
  route.intents = intentHandlers(
    answers,
    (view, intent) => feed({ kind: 'intent', view, intent }),
    (session, option, value) => models.lists.optionSet(session, option, value),
  )
  context.subscriptions.push(
    diff.register(),
    pages.register(),
    ...icons.register(),
    ...features.disposables,
  )
  announceUpdate(context, clientVersion(context))
  const persisted = decodePersisted(context.workspaceState.get(PERSISTED_KEY))
  loop.start(init(persisted, Date.now()))
  feed({
    kind: 'host',
    host: hostAbilities({
      answers,
      readers: features.readers,
      ports: diffPorts(diff),
      own: editorOwn(context.extension.packageJSON),
    }),
  })
  const watch = subscribe({ context, feed, features, models, log })
  const window = vscodeWindow({ workspace: () => watch.current(), terminals: features.terminals })
  startEditorMcp(context, feed, log, window)
  const client = { name: 'localix.code', version: clientVersion(context) }
  return {
    chat,
    repositories: () => features.git.repositories(),
    log,
    install: () => installer.installNow(),
    once: daemonOnce({ locate, client, log }),
  }
}
