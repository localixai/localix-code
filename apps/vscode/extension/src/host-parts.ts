/**
 * Parts of the host's composition kept apart from `host.ts`: the native titles of the chat pages
 * and their actions, the native pickers and the file icon theme, the chat's placement, and the
 * tools the window gives the agent.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import type * as vscode from 'vscode'

import { chatTitleCommands } from './commands/chat-title.ts'
import { changedFiles } from './decorations/changed-files.ts'
import type { EditorFeatures } from './editor-features.ts'
import { IconThemes } from './icons/icon-themes.ts'
import { startEditorMcp } from './mcp/editor-mcp.ts'
import { vscodeWindow } from './mcp/window-host.ts'
import { HarnessIcons } from './pick/harness-icons.ts'
import { NativePicks } from './pick/native-picks.ts'
import type { SafeLog } from './safe-log.ts'
import { placeChat } from './placement/chat-placement.ts'
import type { ChatPages } from './webview/chat-pages.ts'
import type { ViewHub } from './webview/view-hub.ts'
import { ViewTitles } from './webview/view-titles.ts'

/** The native titles of the chat pages and their title actions. */
export function titlesOf(parts: {
  readonly context: vscode.ExtensionContext
  readonly hub: ViewHub
  readonly pages: ChatPages
  readonly features: EditorFeatures
  readonly feed: (event: HostEvent) => void
}): void {
  const { context, hub, pages, features, feed } = parts
  const titles = new ViewTitles({
    state: () => features.decorations.viewState(),
    sidebar: pages.sidebar(),
    exists: (view) => hub.has(view),
    activePanel: () => pages.activePanel(),
    describe: (view, title) => pages.describe(view, title),
  })
  hub.watch(titles)
  context.subscriptions.push(
    pages.onDidChangeActivePanel(() => titles.refresh()),
    ...chatTitleCommands({
      sidebar: pages.sidebar(),
      activePanel: () => pages.activePanel(),
      title: (view) => titles.title(view),
      post: async (view, message) => {
        await pages.revealChat(view)
        hub.postFromHost(view, message)
      },
      toCore: (view, intent) => feed({ kind: 'intent', view, intent }),
    }),
  )
}

/** The native pickers and the file icon theme, which answer pages through the hub. */
export function pagePorts(parts: {
  readonly context: vscode.ExtensionContext
  readonly hub: ViewHub
  readonly pages: ChatPages
  readonly features: EditorFeatures
  readonly feed: (event: HostEvent) => void
  readonly log: SafeLog
}): { readonly picks: NativePicks; readonly icons: IconThemes } {
  const { context, hub, pages, features, feed, log } = parts
  const picks = new NativePicks({
    state: () => features.decorations.viewState(),
    toCore: (view, intent) => feed({ kind: 'intent', view, intent }),
    answer: (view, message) => hub.postFromHost(view, message),
    icons: new HarnessIcons(context.globalStorageUri, log),
    log,
  })
  const icons = new IconThemes({
    log,
    toUri: (view, path) => pages.asWebviewUri(view, path),
    post: (view, message) => hub.postFromHost(view, message),
    readyViews: () => hub.readyViews(),
  })
  return { picks, icons }
}

/** Where the chat goes (`localix.location`). */
export function chatPlacement(parts: {
  readonly context: vscode.ExtensionContext
  readonly log: SafeLog
  readonly pages: ChatPages
}): void {
  const { context, log, pages } = parts
  context.subscriptions.push(
    ...placeChat({ context, log, openBeside: () => void pages.openPanel({ kind: 'home' }, true) }),
  )
}

/** The tools the window gives every chat's agent: itself, and what its language servers know. */
export function editorTools(parts: {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly log: SafeLog
  readonly features: EditorFeatures
  readonly workspace: () => WorkspaceView
}): void {
  const { context, feed, log, features, workspace } = parts
  startEditorMcp(context, feed, log, {
    window: vscodeWindow({ workspace, terminals: features.terminals }),
    changed: () => [...changedFiles(features.decorations.viewState()).keys()],
  })
}
