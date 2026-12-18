/**
 * The host: every adapter wired to the core. Events from the daemon's process, the pages, the
 * settings and the workspace go through one loop into `step`; its effects come back through the
 * effect table to the adapter that owns each. What commands need is the `Chat` it returns.
 */
import type { HostEvent } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { SessionId, ViewState } from '@localix-code/contracts'
import { decodeIntent } from '@localix-code/contracts'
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
import { followProject, projectEditor } from './project/project-parts.ts'
import { chatPlacement, pagePorts, titlesOf } from './host-parts.ts'
import { hostIntents } from './host-intents.ts'
import type { HostIntents, IntentHandlers } from '@localix-code/runtime'
import { hostAbilities, intentHandlers, routeIntent } from '@localix-code/runtime'
import { editorOwn } from './own-keys.ts'
import { ChatAttention } from './notify/attention.ts'
import { NativeCenter } from './notify/center.ts'
import { notifyEffect } from './notify/effect.ts'
import { decodePersisted, PERSISTED_KEY } from './persisted.ts'
import type { SafeLog } from './safe-log.ts'
import { describeError } from '@localix-code/runtime'
import { createStatusBar } from './status/status-bar.ts'
import { ChatPages } from './webview/chat-pages.ts'
import type { ChatView } from './webview/chat-view.ts'
import { ViewHub } from './webview/view-hub.ts'

const FOCUS_COMMAND = 'localix.focus'

interface Parts {
  readonly hub: ViewHub
  readonly pages: ChatPages
  readonly daemon: DaemonProcess
  readonly updates: DaemonUpdates
  readonly timer: DueTimer
  readonly log: SafeLog
  readonly feed: (event: HostEvent) => void
}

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
      await daemon.stopForRestart(true)
      feed({ kind: 'retry' })
    },
    showLogs: () => log.show(),
    openSettings,
    dispose: async () => {
      updates.dispose()
      timer.dispose()
      await daemon.dispose()
    },
  }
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
  readonly center: NativeCenter
  readonly pages: ChatPages
}

/** After each post: a daemon that greeted may want an update; one that speaks another protocol, a fix. */
function watchDaemon(connection: ViewState['connection'], adapters: Adapters): void {
  const { updates, guard } = adapters
  const { daemon } = connection
  if (daemon === null) return
  if (connection.phase === 'ready') {
    updates.daemonReady(daemon.version)
  } else if (daemon.protocol !== LOCALIX_PROTOCOL) guard.mismatch(daemon.version, daemon.protocol)
}

function effectTable(adapters: Adapters, diff: DiffView): ReturnType<typeof effectHandlers> {
  const { context, feed, hub, daemon, link, timer, log, features, center, pages } = adapters
  const status = createStatusBar(
    FOCUS_COMMAND,
    () => features.decorations.viewState(),
    clientVersion(context),
  )
  const attention = new ChatAttention({
    visible: () => pages.visible(),
    badge: (event) =>
      pages.badge(event === null ? undefined : { value: event.count, tooltip: event.title }),
    show: status.show,
    forget: () => center.forget(),
  })
  context.subscriptions.push(
    status.item,
    pages.onDidChangeVisibility(() => {
      attention.visibility()
      if (pages.visible()) feed({ kind: 'wake' })
    }),
  )
  return effectHandlers({
    feed,
    daemon,
    link,
    post: (view, message) => {
      features.decorations.observe(message)
      const state = features.decorations.viewState()
      features.settings(state.settings)
      watchDaemon(state.connection, adapters)
      hub.postFromCore(view, message)
    },
    timer: (at) => timer.set(at),
    ...diffPorts(diff),
    read: (path) => features.files.read(path),
    write: (path, expected, text) => features.files.write(path, expected, text),
    notify: notifyEffect(center, () => pages.visible(), adapters.openSession),
    status: (view) => {
      attention.status(view)
      adapters.updates.status(view.running)
    },
    persist: (persisted) => void context.workspaceState.update(PERSISTED_KEY, persisted),
    log,
  })
}

/**
 * The chat's pages, which take the chat view at once: a page already on screen loads now, and its
 * `ready` comes only after this synchronous start has wired the loop and `route.intents`.
 */
function pagesOf(
  context: vscode.ExtensionContext,
  hub: ViewHub,
  route: {
    intents: IntentHandlers | null
    readonly log: SafeLog
    readonly feed: (event: HostEvent) => void
  },
  chatView: ChatView,
): ChatPages {
  const pages = new ChatPages(context.extensionUri, hub, {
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
  chatView.serve((view) => pages.takeView(view))
  return pages
}

/** The editor's own answers to its pages' intents, over the parts `startHost` made. */
function editorAnswers(parts: {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly hub: ViewHub
  readonly pages: ReturnType<typeof pagesOf>
  readonly log: SafeLog
  readonly chat: ReturnType<typeof chatOf>
  readonly features: EditorFeatures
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
    files: features.files,
    readers: features.readers,
    editor: () => features.editor.messages(),
    icons: (view) => icons.send(view),
    pick: (view, intent) => picks.pick(view, intent),
    install: () => installer.installNow(),
    repositories: () => features.git.repositories(),
    extensionId: context.extension.id,
  })
}

/** Starts everything in a trusted folder; the chat's pages take the chat view (`chatView`). */
export function startHost(
  context: vscode.ExtensionContext,
  log: SafeLog,
  chatView: ChatView,
): CommandDeps {
  const queue: { feed: (event: HostEvent) => void } = { feed: () => undefined }
  const feed = (event: HostEvent): void => queue.feed(event)
  const hub = new ViewHub()
  const diff = new DiffView()
  const center = new NativeCenter()
  const parts = daemonParts({ context, hub, feed, log, center })
  const { daemon, installer, updates } = parts
  const timer = new DueTimer(() => feed({ kind: 'due' }))
  const { features, project } = projectEditor({
    request: parts.link.request,
    notes: parts.notes,
    log,
    broadcast: (message) => hub.postFromCore(null, message),
    answer: (view, message) => hub.postFromHost(view, message),
  })
  const route: { intents: IntentHandlers | null; log: SafeLog; feed: typeof feed } = {
    intents: null,
    log,
    feed,
  }
  const pages = pagesOf(context, hub, route, chatView)
  const { picks, icons } = pagePorts({ context, hub, pages, features, feed, log })
  chatPlacement({ context, log, pages })
  titlesOf({ context, hub, pages, features, feed })
  const chat = chatOf({ hub, pages, daemon, updates, timer, log, feed })
  const openSession = (session: SessionId | null): void =>
    void chat.reveal(session === null ? null : { kind: 'session', session })
  const handlers = effectTable(
    { context, feed, hub, ...parts, timer, log, features, openSession, center, pages },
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
  route.intents = intentHandlers(answers, (view, intent) => feed({ kind: 'intent', view, intent }))
  context.subscriptions.push(
    diff.register(),
    pages.register(),
    ...icons.register(),
    ...features.disposables,
  )
  announceUpdate(context, clientVersion(context), center)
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
  const watch = followProject({ context, feed, log, project, features, notes: parts.notes })
  const window = vscodeWindow({ workspace: () => watch.current(), terminals: features.terminals })
  startEditorMcp(context, feed, log, window)
  const client = { name: 'localix.code', version: clientVersion(context) }
  return {
    chat,
    center,
    repositories: () => features.git.repositories(),
    log,
    install: () => installer.installNow(),
    once: daemonOnce({ locate, client, log }),
    commitInstructions: () => features.decorations.viewState().settings.commitInstructions,
    files: features.files,
    git: features.git,
  }
}
