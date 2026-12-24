/**
 * The chat's page inside its frame: waits for the plugin's port, connects the page store to it
 * (intents out, the host's messages in, the route and drafts kept by the plugin), wears Obsidian's
 * theme, and mounts the shared ui with New Session, History and Settings in its corner, since a
 * side dock gives its view no title bar.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import './tailwind.css'
// Obsidian's theme over the ui's tokens: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './theme.css'

import { ChatCorner, createPageStore, mount, savedState, watchLinks } from '@localix-code/ui'

import type { FromPage, Start, ToPage } from '../bridge.ts'
import { START } from '../bridge.ts'
import { dress } from './dress.ts'
import { passCommands } from './keys.ts'

const page = document.documentElement
const around = parent.document

/** A note dragged from Obsidian carries its own link to it, which only the plugin can read. */
const NOTE_LINK = /^obsidian:\/\//m

/** Hands a drop of Obsidian's own to the plugin, before the composer looks for files in it. */
function takeNotes(tell: (message: FromPage) => void): void {
  window.addEventListener(
    'drop',
    (event) => {
      const text = event.dataTransfer?.getData('text/plain') ?? ''
      if (!NOTE_LINK.test(text)) return
      // The composer's own handler still ends the drag; it finds no file in a link.
      event.preventDefault()
      tell({ type: 'dropped', text })
    },
    { capture: true },
  )
}

function chat(port: MessagePort, start: Start): void {
  const tell = (message: FromPage): void => port.postMessage(message)
  const store = createPageStore({
    post: (intent) => tell({ type: 'intent', intent }),
    saved: savedState(start.saved),
    save: (saved) => tell({ type: 'saved', saved }),
  })
  const heard: { readonly [K in ToPage['type']]: (m: Extract<ToPage, { type: K }>) => void } = {
    host: ({ message }) => store.receive(message),
    dress: () => dress(page, around),
    place: ({ place }) => {
      page.dataset['place'] = place
    },
  }
  port.addEventListener('message', ({ data }: MessageEvent<ToPage>) =>
    (heard[data.type] as (m: ToPage) => void)(data),
  )
  port.start()
  page.dataset['place'] = start.place
  dress(page, around)
  addEventListener('focus', () => tell({ type: 'focused' }))
  passCommands(around)
  takeNotes(tell)
  watchLinks({
    open: async (url) => tell({ type: 'browse', url }),
    copy: async (text) => tell({ type: 'intent', intent: { type: 'copy', text } }),
    tabs: false,
    log: (text) => tell({ type: 'warn', text }),
  })
  const root = document.getElementById('root')
  if (root !== null)
    mount(root, store, { corner: <ChatCorner tell={store.receive} />, agentWindow: true })
  tell({ type: 'intent', intent: { type: 'ready' } })
}

/** Waits for the plugin, and for it alone: only Obsidian's windows have its origin. The plugin
 *  speaks from the main one, also to a chat moved to a window of its own. */
addEventListener('message', function hello(event: MessageEvent) {
  const start = event.data as Start | null
  const [port] = event.ports
  if (event.origin !== origin || start?.type !== START || port === undefined) return
  removeEventListener('message', hello)
  chat(port, start)
})
