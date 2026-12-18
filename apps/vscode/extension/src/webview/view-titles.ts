/**
 * The chat pages' native titles, kept from what the host sees: each page's route (the `route`
 * messages posted to it, the `route` intents it sends), shown as the sidebar view's description
 * and an editor tab's title (the session's title), and as the context keys the title menus read:
 * `localix.chat.route` for the sidebar, `localix.panel.route` for the active editor tab, and
 * `localix.canRename` / `localix.canDelete` from what the device denies.
 */
import type { HostMessage, Intent, Route, ViewId, ViewState } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { RouteTitle } from './route-title.ts'
import type { HubWatcher } from './view-hub.ts'
import { allowedActions, routeIn, routeTitle } from './route-title.ts'

export interface TitlePorts {
  readonly state: () => ViewState
  readonly sidebar: ViewId
  /** Whether `view` is still tracked (prevents late messages from re-adding closed panels). */
  readonly exists?: (view: ViewId) => boolean
  /** The editor tab in front, if one of ours is. */
  readonly activePanel: () => ViewId | null
  /** Sets the page's native title text (the view's description, the tab's title). */
  readonly describe: (view: ViewId, title: string) => void
}

const HOME: Route = { kind: 'home' }

export class ViewTitles implements HubWatcher {
  private readonly routes = new Map<ViewId, Route>()
  private readonly contexts = new Map<string, unknown>()

  constructor(private readonly ports: TitlePorts) {}

  /** A message posted to `view` (null: to every page) or an intent it sent. */
  seen(view: ViewId | null, message: HostMessage | Intent): void {
    const route = routeIn(message)
    const live =
      view !== null &&
      (view === this.ports.sidebar || this.ports.exists === undefined || this.ports.exists(view))
    if (route !== null && live) this.routes.set(view, route)
    this.refresh()
  }

  /** The page went away. */
  gone(view: ViewId): void {
    this.routes.delete(view)
    this.refresh()
  }

  /** What `view` shows now. */
  title(view: ViewId): RouteTitle {
    return routeTitle(this.routes.get(view) ?? HOME, this.ports.state())
  }

  /** Every page's title and the context keys again (the view state or the active tab changed). */
  refresh(): void {
    const state = this.ports.state()
    for (const view of this.routes.keys()) this.ports.describe(view, this.title(view).title)
    const panel = this.ports.activePanel()
    const allowed = allowedActions(state)
    this.setContext('localix.chat.route', this.title(this.ports.sidebar).key)
    this.setContext('localix.panel.route', panel === null ? 'home' : this.title(panel).key)
    this.setContext('localix.canRename', allowed.rename)
    this.setContext('localix.canDelete', allowed.delete)
  }

  private setContext(key: string, value: unknown): void {
    if (this.contexts.get(key) === value) return
    this.contexts.set(key, value)
    void vscode.commands.executeCommand('setContext', key, value)
  }
}
