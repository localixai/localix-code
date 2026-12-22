/**
 * An editor tab's chat after the window is reloaded, over a stand-in for the `vscode` module: the
 * editor hands back what the page saved of itself (`Saved` of packages/ui: its route and its
 * drafts), and the tab opens on the chat it stood on; a state that names none opens the new chat.
 */
import { describe, expect, test } from 'bun:test'

import type { ViewId } from '@localix-code/contracts'

import { ViewHub } from '../src/webview/view-hub.ts'
import { standInVscode } from './support/vscode.ts'

/** The editor's way to bring a panel back, as the extension registered it. */
interface Serializer {
  readonly deserializeWebviewPanel: (panel: unknown, state: unknown) => Promise<void>
}
const registered: Serializer[] = []
const nothing = { dispose: () => undefined }

standInVscode({
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  Disposable: { from: () => nothing },
  EventEmitter: class {
    readonly event = () => nothing
    fire(): void {}
    dispose(): void {}
  },
  Uri: {
    joinPath: (base: { path: string }, ...parts: string[]) => ({
      path: [base.path, ...parts].join('/'),
    }),
  },
  extensions: { all: [] },
  window: {
    registerWebviewPanelSerializer: (_type: string, serializer: Serializer) => {
      registered.push(serializer)
      return nothing
    },
  },
})
const { ChatPages } = await import('../src/webview/chat-pages.ts')

/** A panel as the editor hands it back, with what its page says. */
function panelOf() {
  const listeners: ((raw: unknown) => void)[] = []
  const panel = {
    active: true,
    visible: true,
    webview: {
      cspSource: 'csp',
      asWebviewUri: (uri: unknown) => uri,
      postMessage: () => Promise.resolve(true),
      onDidReceiveMessage: (listener: (raw: unknown) => void) => {
        listeners.push(listener)
        return nothing
      },
    },
    onDidChangeViewState: () => nothing,
    onDidDispose: () => nothing,
  }
  return { panel, ready: () => listeners.forEach((says) => says({ type: 'ready' })) }
}

/** The route a panel comes back on after a reload that left `state` of its page. */
async function reloaded(state: unknown): Promise<unknown> {
  const views: ViewId[] = []
  const pages = new ChatPages({ path: '/ext' } as never, new ViewHub(), {
    message: (view) => views.push(view),
    closed: () => undefined,
  })
  pages.register()
  const { panel, ready } = panelOf()
  await registered.at(-1)?.deserializeWebviewPanel(panel, state)
  ready()
  const [view] = views
  if (view === undefined) throw new Error('the page was not heard')
  return pages.takeOpening(view)
}

describe('an editor tab after the window is reloaded', () => {
  test('stands on the chat its page had open', async () => {
    const route = { kind: 'session', session: 'chat-1' }
    expect(await reloaded({ route, drafts: { 'chat-1': { text: 'and', parts: [] } } })).toEqual(
      route,
    )
  })

  test('is a new chat when it was one, and when its page saved nothing that can be read', async () => {
    const home = { kind: 'home' }
    expect(await reloaded({ route: home, drafts: {} })).toEqual(home)
    for (const state of [undefined, null, 'x', {}, { route: { kind: 'gone' }, drafts: {} }])
      expect(await reloaded(state)).toEqual(home)
  })
})
