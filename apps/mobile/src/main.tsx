/**
 * The phone's page: the first server's form while the phone knows none, then the chat. The chat
 * is the shared ui (`@localix-code/ui`, the same the editor's extension draws) on the shared core
 * run in this page (`client.ts`), connected to localixd's loopback port. Servers and their
 * projects are kept on the phone; switching to another, or saving one's form, ends the
 * connection and loads the page again on it.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// The parts taken from Localix Remote (the drawer, the sheets, the menus), on the chat's tokens.
// oxlint-disable-next-line import/no-unassigned-import
import './kit/app/styles/kit.css'
// Their words, asked for by key as Remote asks.
// oxlint-disable-next-line import/no-unassigned-import
import './kit/shared/i18n/index.ts'
// The phone's own place over the ui's sheets: after them, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './phone.css'

import type { Intent } from '@localix-code/contracts'
import { createPageStore, mount } from '@localix-code/ui'
import { openUrl } from '@tauri-apps/plugin-opener'
import { createRoot } from 'react-dom/client'

import manifest from '../package.json'
import { createClient } from './client.ts'
import { PhoneCorner } from './corner.tsx'
import { PanelSheet } from './panel-sheet.tsx'
import { watchLinks } from './links.tsx'
import { watchToasts } from './toast.tsx'
import { watchFocusRing } from './focus-ring.ts'
import { consoleLog } from './log.ts'
import type { Connection, NewConnection } from './connections.ts'
import {
  addConnection,
  chooseConnection,
  openProject,
  readConnections,
  removeConnection,
  replaceConnection,
} from './connections.ts'
import { Setup } from './setup.tsx'
import { typedOf } from './settings.ts'
import { connectDaemon, pageNet } from './socket.ts'

function rootElement(): HTMLElement {
  return document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))
}

/** Leaves the chat for another server or project: the page starts again from what is kept. */
const restart = (close: () => Promise<void>): void => {
  void close().finally(() => location.reload())
}

function startChat(current: Connection, all: readonly Connection[]): void {
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  // The corner opens a server's form when it mounts; a problem's Settings button asks it to.
  const forms: { open: (shown: 'edit' | 'add') => void } = { open: () => undefined }
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: null,
    save: () => undefined,
  })
  const client = createClient({
    post: (message) => store.receive(message),
    connect: () => connectDaemon(current, pageNet, location.origin),
    folder: current.folder,
    version: manifest.version,
    copy: (text) => navigator.clipboard.writeText(text),
    settings: () => forms.open('edit'),
    log: consoleLog,
  })
  intents.act = client.act
  watchToasts()
  watchFocusRing()
  watchLinks({
    // The phone's own app for the address; the page alone in a browser (its preview) opens a tab.
    open: (url) =>
      '__TAURI_INTERNALS__' in window
        ? openUrl(url)
        : Promise.resolve(void window.open(url, '_blank', 'noopener')),
    copy: (text) => navigator.clipboard.writeText(text),
    log: (text) => consoleLog.warn(text),
  })
  mount(rootElement(), store, {
    panel: (panel) => <PanelSheet {...panel} />,
    corner: (
      <PhoneCorner
        store={store}
        request={client.request}
        folder={current.folder}
        version={manifest.version}
        openFolder={(folder) => {
          openProject(localStorage, current.id, folder)
          restart(client.close)
        }}
        daemons={{
          current,
          all,
          choose: (id) => {
            chooseConnection(localStorage, id)
            restart(client.close)
          },
          save: (given) => {
            replaceConnection(localStorage, { ...current, ...given })
            openProject(localStorage, current.id, given.folder)
            restart(client.close)
          },
          create: (given) => {
            addConnection(localStorage, given)
            restart(client.close)
          },
          forget: () => {
            removeConnection(localStorage, current.id)
            restart(client.close)
          },
        }}
        forms={forms}
      />
    ),
  })
  client.act({ type: 'ready' })
}

/** The first screen, while the phone knows no server: the form, then the chat. */
function showSetup(): void {
  const root = createRoot(rootElement())
  root.render(
    <Setup
      typed={typedOf(null)}
      name=""
      done={(given: NewConnection) => {
        addConnection(localStorage, given)
        location.reload()
      }}
    />,
  )
}

const { current, all } = readConnections(localStorage)
if (current === null) showSetup()
else startChat(current, all)
