/**
 * Localix Code in a browser, in the account cabinet's frame: the head, the rail and one panel.
 * The panel holds the workspace of the daemon in use (the ui's `Workspace`: the project's side,
 * the work session's files, diffs and terminals, its chat) or the connections' page. The client
 * is the runtime's page client over localixd's loopback port; the project is read through
 * localixd (`workspaceOf`). Changing the daemon or the project loads the page again.
 */
// Stylesheets are imported for their effect: Vite bundles them.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import './styles/tailwind.css'
// The cabinet's palette over the ui's tokens: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './styles/platform.css'
import type { Intent } from '@localix-code/contracts'
import type { Connection } from '@localix-code/runtime'
import { connectDaemon, consoleLog, defaultName, pageNet, workspaceOf } from '@localix-code/runtime'
import {
  createDocsStore,
  createLayoutStore,
  createPageStore,
  createWorkspaceAsks,
  Crumbs,
  Workspace,
} from '@localix-code/ui'
import type { ReactNode } from 'react'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import pkg from '../package.json'
import { createClient } from './client.ts'
import { Connect } from './connect.tsx'
import { takeFragment, webConnections } from './connections.ts'
import { Frame } from './frame.tsx'
import type { Section } from './rail.tsx'

/** Dark utilities follow the system, as the palette does (`.dark` is the ui's dark mark). */
function followScheme(): void {
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const set = () => document.documentElement.classList.toggle('dark', dark.matches)
  set()
  dark.addEventListener('change', set)
}

const shelf = localStorage
const kept = webConnections(shelf)
const again = (): void => location.reload()

/** Whether the person gave a server a name of its own. */
const named = (each: Connection): boolean => each.name !== defaultName(each.port)

/**
 * A server as the crumbs name it: its given name, else "localixd", with its port when another
 * kept one would read the same.
 */
function serverName(connection: Connection, all: readonly Connection[]): string {
  if (named(connection)) return connection.name
  const alike = all.filter((each) => !named(each)).length > 1
  return alike ? `localixd :${connection.port}` : 'localixd'
}

/** The head's crumbs: the server in use, and under it the project and the chat when one is open. */
function headCrumbs(
  current: Connection | null,
  parts: Parts | null,
  working: boolean,
  manage: () => void,
): ReactNode {
  const { all } = kept.read()
  return (
    <Crumbs
      servers={all.map((each) => ({
        id: each.id,
        name: serverName(each, all),
        detail: `127.0.0.1:${each.port}`,
      }))}
      server={current?.id ?? null}
      pickServer={(id) => {
        // The server in use leads back to its workspace: on a phone the crumbs are the way back.
        if (id === current?.id) {
          sections.go('workspace')
          return
        }
        kept.choose(id)
        again()
      }}
      manageServers={manage}
      work={
        working && current !== null && parts !== null
          ? {
              store: parts.store,
              folder: current.folder,
              openProject: (path) => {
                kept.openProject(current.id, path)
                again()
              },
            }
          : null
      }
      {...(working ? {} : { place: 'Connections' })}
    />
  )
}

function Connections(props: { readonly current: Connection | null }) {
  const { all, current } = kept.read()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Connect
        origin={location.origin}
        all={all}
        current={current ?? props.current}
        open={(id) => {
          kept.choose(id)
          again()
        }}
        add={(given) => {
          kept.add(given)
          again()
        }}
        forget={(id) => {
          kept.remove(id)
          again()
        }}
      />
    </div>
  )
}

/** The workspace of `connection`: its client, the page's store, the project's readers and the documents. */
function workspaceParts(connection: Connection) {
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: null,
    save: () => undefined,
  })
  const asks = createWorkspaceAsks()
  const client = createClient({
    post: (message) => store.receive(message),
    connect: () => connectDaemon(connection, pageNet, location.origin),
    folder: connection.folder,
    version: pkg.version,
    copy: (text) => navigator.clipboard.writeText(text),
    settings: () => sections.go('connections'),
    ask: asks.ask,
    log: consoleLog,
  })
  intents.act = client.act
  client.act({ type: 'ready' })
  const readers = workspaceOf(client.request, connection.folder, client.project)
  const docs = createDocsStore(shelf, `localix.web.docs.${connection.id}`, (text) =>
    consoleLog.warn(text),
  )
  const layout = createLayoutStore(shelf, 'localix.web.layout')
  return { store, readers, docs, layout, asks }
}

type Parts = ReturnType<typeof workspaceParts>

/** Moves between the sections; set by the page once it is drawn. */
const sections: { go: (section: Section) => void } = { go: () => undefined }

function App(props: { readonly current: Connection | null; readonly parts: Parts | null }) {
  const { current, parts } = props
  const [section, setSection] = useState<Section>(parts === null ? 'connections' : 'workspace')
  useEffect(() => {
    sections.go = setSection
  }, [])
  const working = section === 'workspace' && current !== null && parts !== null
  // The workspace's side over its panes, where it does not fit beside them: the rail's
  // workspace button opens and shuts it, as the desktop's side button does.
  const [over, setOver] = useState(false)
  return (
    <Frame
      crumbs={headCrumbs(current, parts, working, () => setSection('connections'))}
      section={working ? 'workspace' : 'connections'}
      go={(next) => (next === 'workspace' && working ? setOver(!over) : setSection(next))}
      sideOpen={working && over}
      connected={current === null ? 'Connections' : `${current.name}: connections`}
      canWork={parts !== null}
    >
      {working ? (
        <Workspace
          store={parts.store}
          readers={parts.readers}
          folder={current.folder}
          docs={parts.docs}
          layout={parts.layout}
          asks={parts.asks}
          over={{ open: over, set: setOver }}
          openProject={(path) => {
            kept.openProject(current.id, path)
            again()
          }}
        />
      ) : (
        <Connections current={current} />
      )}
    </Frame>
  )
}

followScheme()
takeFragment(shelf, location, history)
// The client is made once, outside React, so a second draw (Strict Mode's) never makes a second.
const { current } = kept.read()
const parts = current === null ? null : workspaceParts(current)
createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App current={current} parts={parts} />
  </StrictMode>,
)
