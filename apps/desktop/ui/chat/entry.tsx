//! The WebView entry is the only place that speaks to the native kit. The chat is the shared one
//! (`@localix-code/ui`, the same the editor's extension draws), in the window's look
//! (`style/tokens.css`), on the shared client run in this page (`host/client.ts`).
import type { Intent } from '@localix-code/contracts'
import { createPageStore, mount } from '@localix-code/ui'
import { createClient } from './host/client'
import { joinFindRow } from './find-row'

declare global {
  /** What the window calls on the chat's page: a frame of localixd's or of the host's. */
  interface Window { A: (name: string, data: unknown, link?: number) => void }
}

// The store posts what the person does; the client is made next, so it is reached late.
const intents: { act: (intent: Intent) => void } = { act: () => {} }
const store = createPageStore({ post: (intent) => intents.act(intent), saved: null, save: () => {} })
// localixd's messages are JSON text already: they go out as an action (`k`) as they are.
const client = createClient({
  post: (message) => store.receive(message),
  notify: (notice) => console.warn(`${notice.level}: ${notice.text}`),
  send: act,
  wire: (text) => post(`k${text}`),
  relink: () => post('k"relink"'),
  copy: (text) => void navigator.clipboard.writeText(text).catch((error: unknown) => console.warn('copy:', error)),
})
intents.act = client.act
window.A = (name, data, link) => {
  client.frame(name, data, link)
}
// A tab of its own: the ui's editor place, which offers no move to another tab.
document.documentElement.dataset['place'] = 'editor'
mount(byId('chat', HTMLElement), store)
joinFindRow(document)
post('r 0 0')
