/**
 * The phone's own parts over the chat, drawn in the chat's corner: the top bar (`TopBar`), the
 * drawer that holds where the person is, and the sheets opened from them: the servers and a
 * server's form, the projects and the folder walk, a file of the project, the settings, and the
 * chat menu's rename and delete.
 */
import type { PageStore } from '@localix-code/ui'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { PhoneDrawer } from './drawer.tsx'
import type { FormShown } from './connection-sheet.tsx'
import { ConnectionSheet } from './connection-sheet.tsx'
import { FileSheet } from './file-sheet.tsx'
import { ProjectsSheet } from './projects-sheet.tsx'
import { ServersSheet } from './servers-sheet.tsx'
import { SettingsSheet } from './settings-sheet.tsx'
import type { ChatQuestion } from './chat-sheets.tsx'
import { ChatSheets } from './chat-sheets.tsx'
import { chatFolders } from './folders.ts'
import { TopBar } from './top-bar.tsx'
import type { Daemons } from './connections.ts'
import { projectsOf } from './connections.ts'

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
}

export function PhoneCorner(props: CornerProps) {
  const { store, request, folder, openFolder, daemons, version, forms } = props
  const [drawer, setDrawer] = useState(false)
  const [file, setFile] = useState<string | null>(null)
  const [servers, setServers] = useState(false)
  const [settings, setSettings] = useState(false)
  const [projects, setProjects] = useState(false)
  const [form, setForm] = useState<FormShown>(null)
  const [question, setQuestion] = useState<ChatQuestion>(null)
  useEffect(() => {
    forms.open = setForm
  }, [forms])
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  return (
    <>
      <TopBar
        store={store}
        folder={folder}
        server={daemons.current.name}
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
        servers={() => setServers(true)}
        projects={() => setProjects(true)}
        settings={() => setSettings(true)}
      />
      <ProjectsSheet
        open={projects}
        setOpen={setProjects}
        request={request}
        server={daemons.current.name}
        folder={folder}
        projects={projectsOf(daemons.current)}
        seen={chatFolders(folder, view.sessions)}
        openFolder={openFolder}
      />
      <FileSheet root={folder} request={request} file={file} close={() => setFile(null)} />
      <ServersSheet
        store={store}
        daemons={daemons}
        open={servers}
        setOpen={setServers}
        form={setForm}
      />
      <ConnectionSheet shown={form} close={() => setForm(null)} daemons={daemons} />
      <ChatSheets store={store} question={question} close={() => setQuestion(null)} />
      <SettingsSheet
        store={store}
        daemons={daemons}
        version={version}
        open={settings}
        setOpen={setSettings}
        servers={() => setServers(true)}
        edit={() => setForm('edit')}
      />
    </>
  )
}
