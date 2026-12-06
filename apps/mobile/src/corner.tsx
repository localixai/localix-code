/**
 * The phone's own parts over the chat, drawn in the chat's corner: the top bar (`TopBar`), the
 * drawer that holds where the person is, and the sheets opened from them: the servers and a
 * server's form, the projects and the folder walk, a file of the project, the settings, and the
 * chat menu's rename and delete, and the servers' own sheets (`server-sheets.tsx`).
 */
import type { Intent } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import { PhoneDrawer } from './drawer.tsx'
import { FileSheet } from './file-sheet.tsx'
import { ProjectsSheet } from './projects-sheet.tsx'
import { SettingsSheet } from './settings-sheet.tsx'
import type { ChatQuestion } from './chat-sheets.tsx'
import { ChatSheets } from './chat-sheets.tsx'
import { chatFolders } from './folders.ts'
import { TopBar } from './top-bar.tsx'
import type { Daemons } from './connections.ts'
import { projectsOf } from './connections.ts'
import { useConnectionName } from './connection-name.ts'
import { StoppedCover } from './local-stopped.tsx'
import type { Updates } from './update.ts'
import { ServerSheets, useServerSheets } from './server-sheets.tsx'

export interface CornerProps {
  readonly store: PageStore
  readonly request: (method: string, params: unknown) => Promise<unknown>
  readonly folder: string
  /** Opens a folder of this server as its project. */
  readonly openFolder: (folder: string) => void
  readonly daemons: Daemons
  /** The app's version, for the settings. */
  readonly version: string
  /** Where the page asks for a server's form (a problem's Settings button). */
  readonly forms: { open: (shown: 'edit' | 'add') => void }
  /** The server of this phone whose sheet opens as the page starts (its install runs). */
  readonly showLocal?: string | null
  /** Where the agents panel asks for an agent's sign-in on this phone's server. */
  readonly signIns: { open: (harness: string) => void }
  /** The page's intents, for a sheet that asks localixd itself (an agent's sign-in). */
  readonly act: (intent: Intent) => void
  /** The app's updates, for the settings; null in a browser. */
  readonly updates: Updates | null
}

export function PhoneCorner(props: CornerProps) {
  const { store, request, folder, openFolder, daemons, version, forms, signIns } = props
  const { showLocal = null } = props
  const [drawer, setDrawer] = useState(false)
  const [file, setFile] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  const [projects, setProjects] = useState(false)
  const [question, setQuestion] = useState<ChatQuestion>(null)
  const sheets = useServerSheets(daemons, showLocal)
  useEffect(() => {
    forms.open = sheets.edit
    signIns.open = sheets.setSignIn
  })
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { act } = props
  const reconnect = useCallback(() => act({ type: 'daemon', action: 'retry' }), [act])
  const serverName = useConnectionName(daemons.current, daemons.local)
  return (
    <>
      <TopBar
        store={store}
        folder={folder}
        server={serverName}
        drawer={() => setDrawer(true)}
        rename={(chat) => setQuestion({ kind: 'rename', chat })}
        remove={(chat) => setQuestion({ kind: 'delete', chat })}
      />
      <PhoneDrawer
        store={store}
        open={drawer}
        setOpen={setDrawer}
        request={request}
        folder={folder}
        daemons={daemons}
        openFile={setFile}
        servers={() => sheets.setServers(true)}
        projects={() => setProjects(true)}
        settings={() => setSettings(true)}
      />
      <ProjectsSheet
        open={projects}
        setOpen={setProjects}
        request={request}
        server={serverName}
        folder={folder}
        projects={projectsOf(daemons.current)}
        seen={chatFolders(folder, view.sessions)}
        openFolder={openFolder}
      />
      <FileSheet root={folder} request={request} file={file} close={() => setFile(null)} />
      <StoppedCover
        local={daemons.local}
        id={daemons.current.local}
        connection={view.connection.phase}
        reconnect={reconnect}
      />
      <ServerSheets store={store} daemons={daemons} sheets={sheets} act={props.act} />
      <ChatSheets store={store} question={question} close={() => setQuestion(null)} />
      <SettingsSheet
        store={store}
        daemons={daemons}
        version={version}
        open={settings}
        setOpen={setSettings}
        servers={() => sheets.setServers(true)}
        edit={() => sheets.edit('edit')}
        updates={props.updates}
      />
    </>
  )
}
