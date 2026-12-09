/**
 * The phone's page: the first server's form while the phone knows none, then the chat. The chat
 * is the shared ui (`@localix-code/ui`, the same the editor's extension draws) on the shared core
 * run in this page (`client.ts`), connected to localixd's loopback port. Servers and their
 * projects are kept on the phone; switching to another, or saving one's form, ends the
 * connection and loads the page again on it. A server this phone runs for itself (`local.ts`) is
 * reached the same way, its port and token asked of the app's shell as the chat connects.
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
// oxlint-disable-next-line import/no-unassigned-import
import './local.css'

import type { Intent } from '@localix-code/contracts'
import { createPageStore, mount } from '@localix-code/ui'
import { connectDaemon, consoleLog, pageNet } from '@localix-code/runtime'
import { openUrl } from '@tauri-apps/plugin-opener'
import { createRoot } from 'react-dom/client'

import manifest from '../package.json'
import { createClient } from './client.ts'
import { PhoneCorner } from './corner.tsx'
import { PanelSheet } from './panel-sheet.tsx'
import { openLink, watchLinks } from './links.tsx'
import { watchToasts } from './toast.tsx'
import { watchFocusRing } from './focus-ring.ts'
import { watchBackKey } from './back.ts'
import { watchResume } from './resume.ts'
import { AgentsOffer } from './agents-offer.tsx'
import type { Updates } from './update.ts'
import { createUpdates } from './update.ts'
import { watchPrefs } from './prefs.ts'
import { feel } from './haptics.ts'
import { watchCues } from './cue-watch.ts'
import { setKitFeel } from './kit/shared/lib/feel.ts'
import type { ReactNode } from 'react'
import { DialogLayer } from './kit/shared/ui/dialog-layer.tsx'
import { useLayer } from './kit/shared/ui/layer-store.ts'
import type { Connection, Daemons, NewConnection } from './connections.ts'
import {
  addConnection,
  chooseConnection,
  localConnection,
  openProject,
  readConnections,
  removeConnection,
  replaceConnection,
  syncLocal,
} from './connections.ts'
import type { Local } from './local.ts'
import { appShell, createLocal } from './local.ts'
import { cueOf } from './local-status.ts'
import type { AgentKey, Phase } from './local-wire.ts'
import { NoServer } from './no-server.tsx'
import { Setup } from './setup.tsx'
import { choseLater } from './setup-later.ts'
import { typedOf } from './settings.ts'

function rootElement(): HTMLElement {
  return document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))
}

/** Leaves the chat for another server or project: the page starts again from what is kept. */
const restart = (close: () => Promise<void>): void => {
  void close().finally(() => location.reload())
}

/** Makes a server on this phone and connects to it: the page starts again on it. */
async function makeLocal(local: Local, agents: readonly AgentKey[]): Promise<void> {
  const server = await local.create('', agents)
  if (server === null) throw new Error('The app could not make the server.')
  addConnection(localStorage, localConnection(server))
}

/** The chat's way to a server: its saved port and token, or those of one this phone runs. */
/**
 * No server yet: the person skipped the first screen to look around. The chat opens as it does
 * while a server starts, and never connects, so no failure is shown for a server nobody added;
 * the menu adds one. It is never kept with the servers.
 */
const NO_SERVER: Connection = { id: 'none', name: 'No server', port: 0, token: '', folder: '' }

function connectTo(current: Connection, local: Local | null) {
  if (current === NO_SERVER) {
    return () => new Promise<never>(() => undefined)
  }
  const mine = current.local
  if (mine === undefined) return () => connectDaemon(current, pageNet, location.origin)
  return async () => {
    if (local === null) throw new Error('This app cannot run a server here.')
    const { port, token } = await local.ready(mine)
    return connectDaemon({ port, token }, pageNet, location.origin)
  }
}

/** A finished install in the hand: done when the server runs, a warning when it failed. */
function feelLocal(local: Local): void {
  const seen = new Map<string, Phase>()
  local.subscribe(() => {
    for (const server of local.snapshot().servers) {
      const cue = cueOf(seen.get(server.id), server.phase)
      seen.set(server.id, server.phase)
      if (cue !== null) feel(cue)
    }
  })
}

/**
 * A server of this phone renamed: its connection keeps the name, for the next start. The page
 * reads the name from the server itself (`connection-name.ts`), so nothing starts again.
 */
function followNames(local: Local): void {
  local.subscribe(() => syncLocal(localStorage, local.snapshot().servers))
}

/** The server of this phone whose sheet opens as the page starts: one being set up. */
function installing(current: Connection, local: Local | null): string | null {
  const mine = local?.snapshot().servers.find((each) => each.id === current.local)
  return mine !== undefined && !mine.installed ? mine.id : null
}

/** The servers the phone knows and what the page does with them; each change starts it again. */
function daemonsOf(
  current: Connection,
  all: readonly Connection[],
  local: Local | null,
  close: () => Promise<void>,
): Daemons {
  return {
    current,
    all,
    choose: (id) => {
      chooseConnection(localStorage, id)
      restart(close)
    },
    save: (given) => {
      replaceConnection(localStorage, { ...current, ...given })
      openProject(localStorage, current.id, given.folder)
      restart(close)
    },
    create: (given) => {
      addConnection(localStorage, given)
      restart(close)
    },
    forget: () => {
      removeConnection(localStorage, current.id)
      restart(close)
    },
    local,
    createLocal: async (agents) => {
      if (local === null) return
      await makeLocal(local, agents)
      restart(close)
    },
    removedLocal: (id) => {
      const gone = all.find((each) => each.local === id)
      if (gone !== undefined) removeConnection(localStorage, gone.id)
      restart(close)
    },
  }
}

/** What this phone runs itself, each null where the app cannot. */
interface Phone {
  readonly local: Local | null
  readonly updates: Updates | null
}

function startChat(current: Connection, all: readonly Connection[], phone: Phone): void {
  const { local, updates } = phone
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
    connect: connectTo(current, local),
    folder: current.folder,
    version: manifest.version,
    copy: (text) => navigator.clipboard.writeText(text),
    settings: () => forms.open(current === NO_SERVER ? 'add' : 'edit'),
    log: consoleLog,
  })
  intents.act = client.act
  watchToasts()
  watchFocusRing()
  watchPrefs()
  watchLinks({
    // The phone's own app for the address; the page alone in a browser (its preview) opens a tab.
    open: (url) =>
      '__TAURI_INTERNALS__' in window
        ? openUrl(url)
        : Promise.resolve(void window.open(url, '_blank', 'noopener')),
    copy: (text) => navigator.clipboard.writeText(text),
    log: (text) => consoleLog.warn(text),
  })
  watchCues(store)
  if (local !== null) {
    local.onOpen(({ url }) => openLink(url))
    feelLocal(local)
    followNames(local)
  }
  mount(rootElement(), store, {
    here: 'mobile',
    panel: (panel) => <PanelSheet {...panel} />,
    agentsOffer: <AgentsOffer local={local} current={current} />,
    ...(current === NO_SERVER ? { noDaemon: <NoServer /> } : {}),
    useLayer: (open: boolean, close: () => void) => {
      useLayer({ open, close })
    },
    frameDialog: (card: ReactNode, close: () => void) => <DialogLayer card={card} close={close} />,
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
        daemons={daemonsOf(current, all, local, client.close)}
        forms={forms}
        showLocal={installing(current, local)}
        act={client.act}
        updates={updates}
      />
    ),
  })
  client.act({ type: 'ready' })
}

/** The first screen, while the phone knows no server: this phone or the form, then the chat. */
function showSetup(local: Local | null): void {
  watchPrefs()
  const root = createRoot(rootElement())
  root.render(
    <Setup
      typed={typedOf(null)}
      name=""
      done={(given: NewConnection) => {
        addConnection(localStorage, given)
        location.reload()
      }}
      local={local}
      createLocal={async (agents) => {
        const server = local === null ? null : await local.create('', agents)
        if (server === null) throw new Error('The app could not make the server.')
        return server.id
      }}
      openLocal={(server) => {
        addConnection(localStorage, localConnection(server))
        location.reload()
      }}
    />,
  )
}

/** The app's updates, when the app can take them; null in a browser or another system. */
async function loadUpdates(): Promise<Updates | null> {
  const shell = await appShell()
  if (shell === null) return null
  const updates = createUpdates(shell)
  try {
    await updates.load()
  } catch (error) {
    consoleLog.warn(`updates are not offered: ${String(error)}`)
    return null
  }
  return updates
}

/** The servers this phone runs, when the app can run them; null in a browser or another system. */
async function loadLocal(): Promise<Local | null> {
  const shell = await appShell()
  if (shell === null) return null
  const local = createLocal(shell)
  try {
    await local.load()
  } catch (error) {
    consoleLog.warn(`servers on this phone are not offered: ${String(error)}`)
    return null
  }
  syncLocal(localStorage, local.snapshot().servers)
  return local
}

watchBackKey()
watchResume()
// The kit's controls (sheets, their drags, a dialog that asks before a loss) play through the
// phone's one vocabulary, on every screen, the first one too.
setKitFeel(feel)

void Promise.all([loadLocal(), loadUpdates()]).then(([local, updates]) => {
  const { current, all } = readConnections(localStorage)
  if (current !== null) startChat(current, all, { local, updates })
  else if (choseLater(localStorage)) startChat(NO_SERVER, all, { local, updates })
  else showSetup(local)
})
