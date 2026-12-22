/**
 * The chat's webviews: the sidebar view (`localix.chat`, handed over by `ChatView`) and editor
 * tabs, each a page with its own `ViewId` in the `ViewHub`. Every page loads the built bundle under the strict CSP, reads
 * only `dist/webview`, `media` and the icon theme extensions' folders, and keeps its state while hidden. What a page sends is handed
 * on raw, to be parsed by the caller (S18); a page closed is reported once.
 */
import { randomBytes } from 'node:crypto'

import type { Route, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { iconThemeRoots } from '../icons/icon-themes.ts'
import { decodePageRoute } from '../persisted.ts'
import { CHAT_VIEW } from './chat-view.ts'
import type { Place } from './page-html.ts'
import { pageHtml } from './page-html.ts'
import type { ViewHub } from './view-hub.ts'

const PANEL_TYPE = 'localix.panel'

function makeViewId(raw: string): ViewId {
  const id = viewId(raw)
  if (id === null) throw new Error('a view id is never empty')
  return id
}

const SIDEBAR: ViewId = makeViewId('sidebar')

export interface PageEvents {
  readonly message: (view: ViewId, raw: unknown) => void
  /** `returns`: the page can come back with the same id (the sidebar's). */
  readonly closed: (view: ViewId, returns: boolean) => void
}

export class ChatPages {
  private panels = 0
  /** Editor tabs by view, and the one the person used last, for where a command's parts go. */
  private readonly open = new Map<ViewId, vscode.WebviewPanel>()
  private readonly opening = new Map<ViewId, Route>()
  private lastPanel: ViewId | null = null
  private sidebarView: vscode.WebviewView | null = null
  /** Fires when the editor tab in front changes. */
  private readonly panelChanged = new vscode.EventEmitter<void>()
  readonly onDidChangeActivePanel = this.panelChanged.event
  /** Fires when a chat comes on screen or leaves it (the sidebar view, an editor tab). */
  private readonly shown = new vscode.EventEmitter<void>()
  readonly onDidChangeVisibility = this.shown.event
  /** What the sidebar's badge says, kept for a view not resolved yet. */
  private badged: vscode.ViewBadge | undefined
  private readonly runId = Date.now().toString(36)
  /** Every page's webview, for URIs it may load (the file icon theme's fonts and images). */
  private readonly webviews = new Map<ViewId, vscode.Webview>()

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly hub: ViewHub,
    private readonly events: PageEvents,
  ) {}

  register(): vscode.Disposable {
    return vscode.Disposable.from(
      this.panelChanged,
      this.shown,
      vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, {
        deserializeWebviewPanel: async (panel, state) => {
          this.restorePanel(panel, decodePageRoute(state) ?? { kind: 'home' })
        },
      }),
    )
  }

  /** Draws the chat into the sidebar's view, whatever was in its webview before. */
  takeView(view: vscode.WebviewView): void {
    this.sidebarView = view
    view.badge = this.badged
    view.onDidChangeVisibility(() => this.shown.fire())
    view.onDidDispose(() => {
      if (this.sidebarView === view) this.sidebarView = null
    })
    this.attach(SIDEBAR, view.webview, view, 'sidebar')
  }

  /** Whether any chat, the sidebar's or an editor tab, is on screen. */
  visible(): boolean {
    return this.sidebarView?.visible === true || [...this.open.values()].some((p) => p.visible)
  }

  /** The count and words on the chat view's badge (the activity bar's), or none. */
  badge(badge: vscode.ViewBadge | undefined): void {
    this.badged = badge
    if (this.sidebarView !== null) this.sidebarView.badge = badge
  }

  /** The sidebar's id, for the title commands of `view/title`. */
  sidebar(): ViewId {
    return SIDEBAR
  }

  /** Our editor tab in front, if one is. */
  activePanel(): ViewId | null {
    for (const [id, panel] of this.open) if (panel.active) return id
    return null
  }

  /** The page's native title: the sidebar view's description, an editor tab's title. */
  describe(view: ViewId, title: string): void {
    const panel = this.open.get(view)
    if (panel !== undefined) panel.title = title.length > 0 ? title : 'Localix Code'
    else if (view === SIDEBAR && this.sidebarView !== null) this.sidebarView.description = title
  }

  /** Shows the sidebar chat, creating its page if it was never shown. */
  async revealSidebar(): Promise<void> {
    await vscode.commands.executeCommand(`${CHAT_VIEW}.focus`)
  }

  /** Opens a chat in an editor tab, showing `route` once its page is up (`takeOpening`). */
  openPanel(route: Route, beside = false): ViewId {
    const panel = vscode.window.createWebviewPanel(
      PANEL_TYPE,
      'Localix Code',
      {
        viewColumn: beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
        preserveFocus: false,
      },
      { retainContextWhenHidden: true, ...this.options() },
    )
    return this.restorePanel(panel, route)
  }

  /** Wires an editor chat panel (newly created or restored after VS Code restart). */
  private restorePanel(panel: vscode.WebviewPanel, route: Route): ViewId {
    this.panels += 1
    const id = makeViewId(`panel-${this.runId}-${this.panels}`)
    // The lab's bird as localixd draws it: the light one on a dark theme, the dark one on a light.
    const media = vscode.Uri.joinPath(this.extensionUri, 'media')
    panel.iconPath = {
      light: vscode.Uri.joinPath(media, 'logo-light.svg'),
      dark: vscode.Uri.joinPath(media, 'logo.svg'),
    }
    this.attach(id, panel.webview, panel, 'editor')
    this.track(id, panel)
    this.opening.set(id, route)
    return id
  }

  /** The route an editor tab was opened for, once: the core takes it with the page's greeting. */
  takeOpening(view: ViewId): Route | null {
    const route = this.opening.get(view) ?? null
    this.opening.delete(view)
    return route
  }

  /** The editor tab used last while it is still on screen, else the sidebar. */
  visibleChat(): ViewId {
    const panel = this.lastPanel === null ? undefined : this.open.get(this.lastPanel)
    return panel?.visible === true && this.lastPanel !== null ? this.lastPanel : SIDEBAR
  }

  /** Shows a chat: the tab, or the sidebar. */
  async revealChat(view: ViewId): Promise<void> {
    const panel = this.open.get(view)
    if (panel === undefined) await this.revealSidebar()
    else panel.reveal(undefined, false)
  }

  /** An absolute path as a URI the page may load; null when the page is gone. */
  asWebviewUri(view: ViewId, path: string): string | null {
    return this.webviews.get(view)?.asWebviewUri(vscode.Uri.file(path)).toString() ?? null
  }

  private track(id: ViewId, panel: vscode.WebviewPanel): void {
    this.open.set(id, panel)
    this.lastPanel = id
    panel.onDidChangeViewState((change) => {
      if (change.webviewPanel.active) this.lastPanel = id
      this.panelChanged.fire()
      this.shown.fire()
    })
    panel.onDidDispose(() => {
      this.open.delete(id)
      this.opening.delete(id)
      this.panelChanged.fire()
      this.shown.fire()
      if (this.lastPanel === id) this.lastPanel = null
    })
  }

  private options(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(this.extensionUri, 'media'),
        ...iconThemeRoots(),
      ],
    }
  }

  private attach(
    id: ViewId,
    webview: vscode.Webview,
    owner: { onDidDispose: vscode.Event<void> },
    place: Place,
  ): void {
    webview.options = this.options()
    // Listen before the page exists: a page that loads fast posts `ready` at once, and a message
    // sent before the listener is lost, leaving the page on its first screen for good.
    const listening = webview.onDidReceiveMessage((raw: unknown) => this.events.message(id, raw))
    this.webviews.set(id, webview)
    this.hub.add(id, {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a webview's own channel, no origin
      post: (message) => void webview.postMessage(message),
    })
    webview.html = this.html(webview, place)
    owner.onDidDispose(() => {
      listening.dispose()
      this.webviews.delete(id)
      this.hub.remove(id)
      this.events.closed(id, id === SIDEBAR)
    })
  }

  private html(webview: vscode.Webview, place: Place): string {
    const asset = (name: string): string =>
      webview
        .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', name))
        .toString()
    return pageHtml({
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      script: asset('index.js'),
      style: asset('index.css'),
      place,
    })
  }
}
