/**
 * The paired plugin's screen: the shared chat once a project is chosen, and until then the
 * product's own choice of one, since every agent works in a folder. Open Folder… is the ui's one
 * dialog over localixd's folders. The corner names the project, beside New Session, History and
 * Settings, for a window with no title bar of its own.
 */
import { commonFolder, folderBrowser, parentFolder } from '@localix-code/runtime'
import {
  ChatCorner,
  FolderPicker,
  IconButton,
  Page,
  PageScope,
  placeOf,
  ProjectChoice,
  usePageSelector,
  useWorkspaceKeys,
} from '@localix-code/ui'
import { useEffect, useMemo, useState } from 'react'

import type { Chat } from './chat.ts'

/** Where the folder dialog starts: beside the project open, else at home, else beside the others. */
function startOf(folder: string | null, home: string | null, projects: readonly string[]): string {
  if (folder !== null) return parentFolder(folder) ?? folder
  return home ?? commonFolder(projects.map((path) => parentFolder(path) ?? '/')) ?? '/'
}

export function ChatScreen({ chat }: { readonly chat: Chat }) {
  const { store, request } = chat
  const [folder, setFolder] = useState(chat.folder)
  const [walking, setWalking] = useState(false)
  const walk = (): void => setWalking(true)
  useEffect(() => chat.onOpenFolder(walk), [chat])
  useWorkspaceKeys({ 'open-folder': walk })
  const { projects, system } = usePageSelector(store, ({ view }) => ({
    projects: view.projects,
    system: view.system,
  }))
  const home = system?.home ?? null
  const browser = useMemo(() => folderBrowser(request, home), [request, home])
  const open = (path: string): void => {
    chat.openProject(path)
    setFolder(path)
  }
  const slots = {
    openProject: open,
    pickerOverComposer: true,
    corner: (
      <>
        <IconButton
          icon="folder"
          size="sm"
          label={folder === null ? 'Open Folder' : `Project: ${browser.name(folder)}`}
          aria-haspopup="dialog"
          onClick={walk}
        />
        <ChatCorner tell={store.receive} />
      </>
    ),
  }
  return (
    <>
      {folder === null ? (
        <PageScope store={store} slots={slots}>
          <main className="lx-ground lx-viewport">
            <ProjectChoice store={store} />
          </main>
        </PageScope>
      ) : (
        <Page store={store} place={placeOf(document.documentElement)} slots={slots} />
      )}
      <PageScope store={store}>
        <FolderPicker
          {...browser}
          open={walking}
          close={() => setWalking(false)}
          start={startOf(
            folder,
            home,
            projects.map(({ path }) => path),
          )}
          where={system?.name ?? 'this computer'}
          choose={open}
        >
          {null}
        </FolderPicker>
      </PageScope>
    </>
  )
}
