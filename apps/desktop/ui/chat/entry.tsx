//! The WebView entry is the only place that speaks to the native kit. The chat is the shared one
//! (`@localix-code/ui`, the same the editor's extension draws), in the window's look
//! (`style/tokens.css`), on the shared client run in this page (`host/client.ts`).
import type { Intent } from '@localix-code/contracts'
import { createPageStore, mount } from '@localix-code/ui'
import { useSyncExternalStore } from 'react'
import { ChatCorner } from './corner'
import { Pills } from './pills/pills'
import { createClient } from './host/client'
import { joinFindRow } from './find-row'
import { followWebLinks } from './web-links'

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
  // The page is no secure context, so it has no clipboard of its own: the window writes it.
  copy: (text) => act({ llx: 'copy', text }),
})
intents.act = client.act
window.A = (name, data, link) => {
  client.frame(name, data, link)
}
// A tab of its own: the ui's editor place, which offers no move to another tab.
document.documentElement.dataset['place'] = 'editor'
/** The project's branch and changes over the composer, as the window last told them. */
function ProjectPills() {
  const sources = useSyncExternalStore(client.window.subscribe, client.window.sources)
  return <Pills git={sources.git} count={sources.changes} menu={menuUnder} send={act} />
}
// The editor's commands and their keys are not the app's: no start row shows keys of its own.
mount(byId('chat', HTMLElement), store, {
  overComposer: <ProjectPills />,
  corner: <ChatCorner tell={store.receive} />,
  bindings: {},
})
joinFindRow(document)
// A web link in an answer opens where the window opens links: the page itself goes nowhere.
followWebLinks(document, (url) => act({ open: url }))
post('r 0 0')
