/**
 * The chat view's one provider (`localix.chat`), registered once at activation, which hands the
 * view to whoever serves it now: the page that says why the extension waits for a folder's trust,
 * then the chat's pages. The editor resolves a view only once and never again for a provider
 * registered later, so a view already on screen when trust is granted is handed to the new
 * server here, in place, with no reload asked of the person.
 */
import * as vscode from 'vscode'

export const CHAT_VIEW = 'localix.chat'

/** Draws a resolved chat view; a server takes over the view's webview whole. */
type ServeView = (view: vscode.WebviewView) => void

export class ChatView implements vscode.WebviewViewProvider {
  private server: ServeView | null = null
  private view: vscode.WebviewView | null = null

  register(): vscode.Disposable {
    return vscode.window.registerWebviewViewProvider(CHAT_VIEW, this, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  }

  /** Who draws the view from now on; a view already resolved is handed over at once. */
  serve(server: ServeView): void {
    this.server = server
    if (this.view !== null) server(this.view)
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view
    view.onDidDispose(() => {
      if (this.view === view) this.view = null
    })
    this.server?.(view)
  }
}
