/**
 * The chat's native title actions, for the sidebar view (`view/title`) and for our editor tabs
 * (`editor/title`, the `.editor` ids, acting on the tab in front): a new chat, the history, and
 * on a session, Rename (a native input box, then the core's `session.rename`) and Delete (a modal
 * confirm, then `session.delete`, and the page goes home); the gear opens the one Settings on its
 * list, and Computers… and Agents… open it on their sections. Show Logs and the daemon's own
 * settings file are the existing commands.
 */
import type { CoreIntent, HostMessage, ViewId } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { RouteTitle } from '../webview/route-title.ts'

export interface TitleDeps {
  readonly sidebar: ViewId
  readonly activePanel: () => ViewId | null
  readonly title: (view: ViewId) => RouteTitle
  /** Posts to a page (waiting for it when it is not up) and shows it. */
  readonly post: (view: ViewId, message: HostMessage) => Promise<void>
  readonly toCore: (view: ViewId, intent: CoreIntent) => void
}

async function rename(deps: TitleDeps, view: ViewId): Promise<void> {
  const { session, title } = deps.title(view)
  if (session === null) return
  const next = await vscode.window.showInputBox({
    title: 'Rename Session',
    value: title,
    validateInput: (text) => (text.trim().length === 0 ? 'A session needs a name' : null),
  })
  if (next === undefined || next.trim() === title) return
  deps.toCore(view, { type: 'session.rename', id: session, title: next.trim() })
}

async function remove(deps: TitleDeps, view: ViewId): Promise<void> {
  const { session, title } = deps.title(view)
  if (session === null) return
  const name = title.length > 0 ? title : 'this session'
  const choice = await vscode.window.showWarningMessage(
    `Delete “${name}”?`,
    { modal: true, detail: "The agent's history of it is removed too." },
    'Delete',
  )
  if (choice !== 'Delete') return
  deps.toCore(view, { type: 'session.delete', id: session })
  await deps.post(view, { type: 'route', route: { kind: 'home' } })
}

type Action = (deps: TitleDeps, view: ViewId) => Promise<void> | void

const ACTIONS: Readonly<Record<string, Action>> = {
  'localix.history': (deps, view) => deps.post(view, { type: 'show', screen: 'history' }),
  'localix.settings': (deps, view) => deps.post(view, { type: 'show', screen: 'settings' }),
  'localix.agents': (deps, view) => deps.post(view, { type: 'show', screen: 'agents' }),
  'localix.daemon': (deps, view) => deps.post(view, { type: 'show', screen: 'daemon' }),
  'localix.renameChat': rename,
  'localix.deleteChat': remove,
}

const EDITOR_ONLY: Readonly<Record<string, Action>> = {
  'localix.newChat.editor': (deps, view) =>
    deps.post(view, { type: 'route', route: { kind: 'home' } }),
}

export function chatTitleCommands(deps: TitleDeps): vscode.Disposable[] {
  const inPanel = (action: Action) => (): Promise<void> | void => {
    const view = deps.activePanel()
    return view === null ? undefined : action(deps, view)
  }
  return [
    ...Object.entries(ACTIONS).flatMap(([id, action]) => [
      vscode.commands.registerCommand(id, () => action(deps, deps.sidebar)),
      vscode.commands.registerCommand(`${id}.editor`, inPanel(action)),
    ]),
    ...Object.entries(EDITOR_ONLY).map(([id, action]) =>
      vscode.commands.registerCommand(id, inPanel(action)),
    ),
  ]
}
