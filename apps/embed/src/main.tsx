/**
 * The chat as a page for another app of the lab: the same client and ui as in the browser's panel
 * and the window, run in a frame of the app's (`protocol.ts`). The app carries localixd's messages,
 * says which of its screens the person looks at, and names the programs that serve its tools; the
 * page offers the screen as the message's context, exactly as an editor's file or a browser's tab
 * is offered. Whether the agent asks before it uses a tool is the chat's own mode, as everywhere.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import './tailwind.css'
// The app's ground under the chat: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './embed.css'

import type { ContextRef, Intent, SessionId, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import {
  consoleLog,
  createPageClient,
  followPresence,
  pageActions,
  pageIntents,
  pageReaders,
  presenceOf,
} from '@localix-code/runtime'
import {
  beginSignIn,
  ChatCorner,
  ChatLinks,
  createPageStore,
  mount,
  watchLinks,
} from '@localix-code/ui'
import type { PageStore } from '@localix-code/ui'
import type { McpServer } from '@localix-ai/localixd-sdk'
import { useSyncExternalStore } from 'react'

import type { Links, Screens } from './link.ts'
import { links, screens } from './link.ts'
import type { FromApp, FromPage, Linked, Look, Screen, Start, Tools } from './protocol.ts'
import { READY, START } from './protocol.ts'
import { accountOf, changes, chatOf } from './tell.ts'

/** The page's one view: the chat. */
const VIEW = viewId('embed') as ViewId

function dress(look: Look): void {
  const root = document.documentElement
  root.dataset['appearance'] = look.theme
  root.toggleAttribute('data-glass', look.glass)
}

const serverOf = (tools: Tools): McpServer => ({
  type: 'stdio',
  name: tools.name,
  command: tools.command,
  args: [...tools.args],
  env: Object.entries(tools.env).map(([name, value]) => ({ name, value })),
})

const refOf = (screen: Screen): ContextRef => ({ kind: 'view', at: screen.at, label: screen.label })

/** What the app says the chat is linked to, at the head of the chat. */
function linkedTo(tell: (message: FromPage) => void) {
  let told: readonly Linked[] = []
  const watchers = new Set<() => void>()
  const watch = (heard: () => void): (() => void) => {
    watchers.add(heard)
    return () => watchers.delete(heard)
  }
  const now = (): readonly Linked[] => told
  return {
    heard: (next: readonly Linked[]): void => {
      told = next
      for (const heard of watchers) heard()
    },
    Row: () => (
      <ChatLinks
        links={useSyncExternalStore(watch, now)}
        open={({ at, offered }) => tell({ type: offered ? 'link' : 'show', at })}
      />
    ),
  }
}

/** Runs `act` once `what` is on the page: words for the message wait until it can be written. */
function onceDrawn(what: string, act: () => void): void {
  if (document.querySelector(what) !== null) return act()
  const seen = new MutationObserver(() => {
    if (document.querySelector(what) === null) return
    seen.disconnect()
    // Its own listeners are set after it is drawn.
    requestAnimationFrame(act)
  })
  seen.observe(document.body, { childList: true, subtree: true })
}

/** Keeps the app told of the chat in sight and of the account. */
function tellApp(store: PageStore, tell: (message: FromPage) => void): void {
  const tellChat = changes(tell)
  const tellAccount = changes(tell)
  store.subscribe(() => {
    const { view, route } = store.snapshot()
    tellChat(chatOf(view, route))
    tellAccount({ type: 'account', account: accountOf(view) })
  })
}

type Hearing = { readonly [K in FromApp['type']]: (m: Extract<FromApp, { type: K }>) => void }

/** What each of the app's messages does here. */
function hearing(
  store: PageStore,
  way: Links,
  asked: Screens,
  linked: (links: readonly Linked[]) => void,
): Hearing {
  const post = store.receive
  return {
    open: way.heard,
    closed: way.heard,
    said: way.heard,
    text: asked.heard,
    look: ({ look }) => dress(look),
    screen: ({ screen }) => post({ type: 'sight', sight: screen && refOf(screen) }),
    linked: ({ links: next }) => linked(next),
    chat: ({ chat: id }) =>
      store.host.navigate(
        id === null ? { kind: 'home' } : { kind: 'session', session: id as SessionId },
      ),
    draft: ({ text, screen }) =>
      onceDrawn('[role="textbox"], textarea', () => {
        const words = text === '' ? [] : [{ kind: 'text', text } as const]
        const ref = screen ? [{ kind: 'ref', ref: refOf(screen) } as const] : []
        post({ type: 'insert', parts: [...words, ...ref] })
        post({ type: 'focus' })
      }),
    signIn: () => beginSignIn(store.host, 'browser'),
    signOut: () => store.host.post({ type: 'account.signout' }),
  }
}

function chat(port: MessagePort, start: Start): void {
  const tell = (message: FromPage): void => port.postMessage(message)
  const way = links({ postMessage: tell })
  const asked = screens({ postMessage: tell })
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: null,
    save: () => undefined,
  })
  const post = store.receive
  const readers = { view: asked.read }
  const client = createPageClient({
    post,
    connect: way.connect,
    folder: start.folder,
    client: start.client,
    view: VIEW,
    answers: (parts) =>
      pageIntents(
        {
          ...parts,
          post,
          readers,
          copy: async (text) => tell({ type: 'copy', text }),
          log: consoleLog,
          own: () => ({
            'ref.show': (_view, { ref }) => {
              if ('at' in ref) tell({ type: 'show', at: ref.at })
            },
          }),
        },
        VIEW,
      ),
    readers: () => pageReaders(consoleLog, readers),
    daemonActions: pageActions(),
    log: consoleLog,
    servers: start.tools.map(serverOf),
  })
  intents.act = client.act
  followPresence(window, (moment) => client.hostEvent(presenceOf(moment)))

  const linked = linkedTo(tell)
  const heard = hearing(store, way, asked, linked.heard)
  port.addEventListener('message', ({ data }: MessageEvent<FromApp>) =>
    (heard[data.type] as (m: FromApp) => void)(data),
  )
  port.start()

  tellApp(store, tell)
  watchLinks({
    open: async (url) => tell({ type: 'browse', url }),
    copy: async (text) => tell({ type: 'copy', text }),
    // The app opens an address its own way, whichever keys were held.
    tabs: false,
    log: (text) => consoleLog.warn(text),
  })
  const root = document.getElementById('root')
  if (root !== null) {
    mount(root, store, {
      corner: (
        <>
          <linked.Row />
          <ChatCorner tell={post} />
        </>
      ),
      pickerOverComposer: true,
      modeInSight: true,
    })
  }
  client.act({ type: 'ready' })
  // Asked for as a person would, once the client runs: it is the client that opens a chat.
  if (start.chat !== null) {
    store.host.navigate({ kind: 'session', session: start.chat as SessionId })
  }
}

/** Waits for the parent, and for it alone: a page of the same origin that holds this frame. */
addEventListener('message', function hello(event: MessageEvent) {
  const [port] = event.ports
  const said = event.data as { readonly type?: unknown; readonly start?: Start } | null
  if (event.source !== parent || event.origin !== origin || said?.type !== START) return
  if (port === undefined || said.start === undefined) return
  removeEventListener('message', hello)
  dress(said.start.look)
  chat(port, said.start)
})
parent.postMessage({ type: READY }, origin)
