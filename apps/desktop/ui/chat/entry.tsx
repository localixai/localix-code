//! The WebView entry is the only place that speaks to the native kit. The chat is the shared one
//! (`@localix-code/ui`, the same the editor's extension draws), in the window's look
//! (`style/tokens.css`), on the shared client run in this page (`host/client.ts`). The same page
//! marked `data-welcome` is the app's welcome, which the window lays over all it holds
//! (`browser/welcome.rs`): it draws the welcome alone and says `welcome done` at its end.
import type { Intent } from '@localix-code/contracts'
import { ChatCorner, createPageStore, mount, mountWelcome } from '@localix-code/ui'
import { createClient } from './host/client'
import { flagKeeper } from './host/flags'
import { joinFindRow } from './find-row'
import { followWebLinks } from './web-links'

declare global {
  /** What the window calls on the chat's page: a frame of localixd's or of the host's. */
  interface Window {
    A: (name: string, data: unknown, link?: number) => void
    /** The settings' look the window gives its pages; here, the pages' own flags it keeps. */
    __deskLook?: {
      readonly flags?: Readonly<Record<string, boolean>>
      /** The window shows the welcome over all it holds, so its chats never do. */
      readonly windowWelcome?: boolean
    }
  }
}

/** The chat on its link to localixd. */
function chat(): void {
  // The store posts what the person does; the client is made next, so it is reached late.
  const intents: { act: (intent: Intent) => void } = { act: () => {} }
  // The page remembers nothing of its own: its flags are the app's, told at its start and kept by
  // the app for every chat page (`host/flags.ts`).
  const flags = window.__deskLook?.flags ?? {}
  const keepFlags = flagKeeper(flags, (key, value) => act({ llx: 'flag', key, value }))
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: { route: { kind: 'home' }, drafts: {}, flags },
    save: (saved) => keepFlags(saved.flags),
  })
  // localixd's messages are JSON text already: they go out as an action (`k`) as they are.
  const client = createClient({
    post: (message) => store.receive(message),
    notify: (notice) => console.warn(`${notice.level}: ${notice.text}`),
    send: act,
    wire: (text) => post(`k${text}`),
    relink: () => post('k"relink"'),
    update: () => post('k"update"'),
    // The page is no secure context, so it has no clipboard of its own: the window writes it.
    copy: (text) => act({ llx: 'copy', text }),
    // A chip's menu opens whole above it, its foot 4 pt over the chip, as the kit's `menuAbove`.
    menu: (x, y, entries) => systemMenu(x, y - 4, entries, true),
  })
  intents.act = client.act
  window.A = (name, data, link) => {
    client.frame(name, data, link)
  }
  mount(byId('chat', HTMLElement), store, {
    here: 'desktop',
    ownWelcome: window.__deskLook?.windowWelcome === true,
    corner: <ChatCorner tell={store.receive} />,
  })
  joinFindRow(document)
  post('r 0 0')
}

// A page of its own, the chat in a tab or the welcome over the window: the ui's editor place,
// which offers no move to another tab and lies on the window's ground.
document.documentElement.dataset['place'] = 'editor'
// A web link in an answer, or the welcome's link to where to get a place, opens where the window
// opens links: the page itself goes nowhere.
followWebLinks(document, (url) => act({ open: url }))
if ('welcome' in document.documentElement.dataset) {
  mountWelcome(byId('chat', HTMLElement), { here: 'desktop' }, () => post('welcome done'))
} else {
  chat()
}
