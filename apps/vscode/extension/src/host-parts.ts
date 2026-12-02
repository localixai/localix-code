/**
 * Parts of the host's composition kept apart from `host.ts`: the native titles of the chat pages
 * and their actions, the native pickers and the file icon theme, the starred and recent models,
 * and the chat's placement.
 */
import type { HostEvent } from '@localix-code/core'
import * as vscode from 'vscode'

import { chatTitleCommands } from './commands/chat-title.ts'
import type { EditorFeatures } from './editor-features.ts'
import { IconThemes } from './icons/icon-themes.ts'
import { HarnessIcons } from './pick/harness-icons.ts'
import { NativePicks } from './pick/native-picks.ts'
import type { SafeLog } from './safe-log.ts'
import { placeChat } from './placement/chat-placement.ts'
import { ModelLists } from './settings/model-lists.ts'
import type { ChatPages } from './webview/chat-pages.ts'
import type { ViewHub } from './webview/view-hub.ts'
import { ViewTitles } from './webview/view-titles.ts'

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('localix')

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

/** Starred and recent models; `changed` is set to send the settings again once they are read. */
export function modelListsOf(
  context: vscode.ExtensionContext,
  features: EditorFeatures,
  log: SafeLog,
): { readonly lists: ModelLists; changed: () => void } {
  const out: { readonly lists: ModelLists; changed: () => void } = {
    changed: () => undefined,
    lists: new ModelLists({
      state: () => features.decorations.viewState(),
      recentStore: context.globalState,
      favorites: () => config().get<unknown>('favoriteModels', []),
      writeFavorites: (list) =>
        config().update('favoriteModels', list, vscode.ConfigurationTarget.Global),
      changed: () => out.changed(),
      warn: (message) => log.warn(message),
    }),
  }
  return out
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
