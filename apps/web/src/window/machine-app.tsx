/**
 * The window of one machine on every host (the app, a browser, the dev preview): the window bar (the lab's mark, then the crumbs: machine,
 * project, chat), the workspace under it. The machine crumb picks another machine of the account
 * or adds one; the project crumb opens a project of the machine, or a folder walked to under it.
 * A machine the app runs itself (a phone's own server) adds its own: its sheet from the machine's
 * menu (`manageServer`), what stands in the workspace's place while it cannot be reached (`body`,
 * a stopped server's cover), and its sheets over the window (`over`).
 */
import type { Request } from '@localix-code/runtime'
import { commonFolder, consoleLog, folderBrowser, parentFolder } from '@localix-code/runtime'
import type {
  Carry,
  AppSettings,
  DocsStore,
  Keeper,
  MachinesSlot,
  OnDisk,
  LayoutStore,
  PageStore,
  WorkspaceAsks,
  WorkspaceReaders,
} from '@localix-code/ui'
import {
  AddMachine,
  Crumbs,
  FolderPicker,
  usePageSelector,
  WebPagesContext,
  Workspace,
} from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { WindowPage } from '@localix-code/ui/window'
import { devicePages } from '../host/platform/device-pages.ts'
import { openFolderWith } from './open-folder.ts'

export interface MachineAppParts {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly docs: DocsStore
  readonly layout: LayoutStore
  readonly asks: WorkspaceAsks
  readonly folder: string
  readonly machine: {
    readonly id: string
    readonly name: string
    readonly detail: string
    readonly root: string
  }
  readonly list: readonly MachineAppParts['machine'][]
  readonly select: (id: string) => void
  readonly add?: () => Promise<void>
  readonly closed: boolean
  readonly closeProject: () => void
  readonly request: Request
  readonly openProject: (path: string, chat?: string) => void
  /** Opens the machine in use's own sheet; none where the machine has none. */
  readonly manageServer?: () => void
  /** Adds a machine whatever the list holds (a phone's own server); else as the account adds. */
  readonly addAlways?: boolean
  /** What stands in the workspace's place while its machine cannot be reached. */
  readonly body?: ReactNode
  /** The machine's own sheets, over the window. */
  readonly over?: ReactNode
  /** The machine's own way of adding agents, on the agents page (a phone's own server). */
  readonly agentsOffer?: ReactNode
  /** The localixd the app keeps for this machine (this Mac's own), for its status item and Settings. */
  readonly keeper?: Keeper
  readonly onDisk?: OnDisk
  /** What the app adds to Settings of its own (a phone's: its updates, the hand's touches). */
  readonly app?: AppSettings
  /** The window is served to its chats' agents: Settings offers Agent access. */
  readonly agentWindow?: true
  /** Opens another window of the page (New Window, a tab torn out); none where there is one. */
  readonly newWindow?: (carry: Carry | null) => void
  /** The machines the window can reach, for the machines screen and the crumbs' Machines…. */
  readonly machines?: MachinesSlot
  /** The window has no Localix Account to show (a browser with no machine): the side leaves it out. */
  readonly noAccount?: true
  /** What a new chat shows with no machine to reach (the phone's after Skip, `phone-none.tsx`). */
  readonly noDaemon?: ReactNode
  /** Makes a key a new machine joins the account with, on the machine in use: Add Machine… then
   *  opens the window's own way to add one (`AddMachine`). */
  readonly enrollKey?: () => Promise<string>
  /** Where the host's Open Folder… (a new chat's, with no project open) finds the window's own. */
  readonly walk?: { open: () => void }
}

/** What the machine's window adds to the workspace where it has it; the machines screen's Add
 *  Machine… is the window's one way to add a machine (`add`), as the crumbs' menu offers it. */
const ownParts = (parts: MachineAppParts, add: () => void) => ({
  ...(parts.agentsOffer ? { agentsOffer: parts.agentsOffer } : {}),
  ...(parts.keeper ? { keeper: parts.keeper } : {}),
  ...(parts.onDisk ? { onDisk: parts.onDisk } : {}),
  ...(parts.app ? { app: parts.app } : {}),
  ...(parts.agentWindow ? { agentWindow: true as const } : {}),
  ...(parts.newWindow ? { newWindow: parts.newWindow } : {}),
  ...(parts.machines ? { machines: { ...parts.machines, add } } : {}),
  ...(parts.noDaemon ? { noDaemon: parts.noDaemon } : {}),
  ...(parts.noAccount ? { ownAccount: true } : {}),
})

/**
 * Where the folder browser starts, and the recent projects it lists there: beside the folder the
 * machine's window starts in, where the host knows it (the app's home); else (a browser) at the
 * home folder the machine says, then beside the projects it lists, the root only with neither.
 */
function useWalkStart(store: PageStore, root: string) {
  // The projects and the machine's home alone: the window around every chat is not drawn again by
  // a word streamed into one.
  const { projects, system } = usePageSelector(store, (snap) => ({
    projects: snap.view.projects,
    system: snap.view.system,
  }))
  const home = system?.home ?? null
  return useMemo(() => {
    const recent = projects.map((project) => ({ name: project.name, path: project.path }))
    const beside = commonFolder(recent.map((project) => parentFolder(project.path) ?? '/'))
    const collection = root === '' ? (home ?? beside ?? '/') : (parentFolder(root) ?? root)
    // Nothing better known than the machine's root: said, never started there silently.
    const note =
      root === '' && home === null && beside === null
        ? 'This machine has not said its home folder, so this starts at its root.'
        : undefined
    return { collection, recent, note }
  }, [projects, root, home])
}

/** Add Another Computer, hearing the account through the machine in use: the new computer is
 *  seen joining it, and opened from the window's machines. */
function AddHere(props: {
  readonly parts: MachineAppParts
  readonly open: boolean
  readonly close: () => void
}) {
  const { store, enrollKey, machines } = props.parts
  const account = usePageSelector(store, (snap) => snap.view.account)
  return (
    <AddMachine
      open={props.open}
      close={props.close}
      {...(enrollKey ? { enrollKey, heard: { account, post: store.host.post } } : {})}
      {...(machines ? { machines } : {})}
    />
  )
}

/** The host's own way to add a machine where it has one (the stand's second machine, a phone's
 *  server); else the window's `AddMachine` dialog (`openAdd`), with or without an enroll key. */
function addServerOf(parts: MachineAppParts, openAdd: () => void): () => void {
  const { add, enrollKey, list, addAlways } = parts
  if (add !== undefined && enrollKey === undefined && (list.length < 2 || addAlways === true))
    return () => void add()
  return openAdd
}

export function MachineApp({ parts }: { readonly parts: MachineAppParts }) {
  const { store, request, openProject } = parts
  const { closed, machine } = parts
  // No project open: the workspace stands with no folder, its side the machine's projects.
  const folder = closed ? '' : parts.folder
  const { collection, recent, note } = useWalkStart(store, machine.root)
  const [walking, setWalking] = useState(false)
  const [adding, setAdding] = useState(false)
  const addServer = addServerOf(parts, () => setAdding(true))
  const browser = useMemo(() => folderBrowser(request, collection), [request, collection])
  // Open Folder… is the system's own panel where the folders are this computer's (`onDisk`), else
  // the one dialog in the middle of the window, from wherever it is asked.
  const openFolder = openFolderWith(parts.onDisk, {
    project: openProject,
    walk: () => setWalking(true),
    warn: (text) => consoleLog.warn(text),
  })
  const { walk } = parts
  useEffect(() => {
    if (walk) walk.open = openFolder
  })
  const machineCrumbs = (work: Parameters<typeof Crumbs>[0]['work']) => (
    <Crumbs
      servers={parts.list}
      server={machine.id}
      pickServer={parts.select}
      addServer={addServer}
      {...(parts.manageServer ? { manageServer: parts.manageServer } : {})}
      work={work}
    />
  )
  const lead = (
    <FolderPicker
      {...browser}
      open={walking}
      start={collection}
      recent={recent}
      note={note}
      where={machine.name}
      choose={openProject}
      close={() => setWalking(false)}
    >
      {
        // A machine that cannot be reached shows itself alone, its menu the way to its sheet.
        // With no machine (a phone's after Skip) there is no project to name either; with no
        // project open on one, the project's step says so and lists the machine's projects.
        machineCrumbs(
          parts.body === undefined && (folder !== '' || closed)
            ? { store, folder, openProject, openFolder, closeProject: parts.closeProject }
            : null,
        )
      }
    </FolderPicker>
  )
  return (
    <div className="lx-ground lx-viewport">
      {parts.body !== undefined ? (
        <WindowPage lead={lead}>{parts.body}</WindowPage>
      ) : (
        // The device's pages, in every window it draws (`device-pages.ts`); none where a link
        // opens outside.
        <WebPagesContext.Provider value={devicePages()}>
          <Workspace
            key={machine.id}
            lead={lead}
            store={store}
            readers={parts.readers}
            folder={folder}
            docs={parts.docs}
            layout={parts.layout}
            asks={parts.asks}
            openProject={openProject}
            openFolder={openFolder}
            {...(closed ? {} : { closeProject: parts.closeProject })}
            machine={machine.name}
            {...ownParts(parts, addServer)}
          />
        </WebPagesContext.Provider>
      )}
      {parts.over}
      <AddHere parts={parts} open={adding} close={() => setAdding(false)} />
    </div>
  )
}
