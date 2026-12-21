/**
 * What the crumbs are given, by both of their faces: the head's line (`crumbs.tsx`) and the phone
 * drawer's switch (`place-rows.tsx`), whose menus `place-entries.tsx` builds.
 */
import type { FolderState } from '../files/tree-rows.ts'
import type { PageStore } from '../page/store.ts'
import type { WalkFolder } from './folder-steps.tsx'

/** A server the page can reach. */
export interface CrumbServer {
  readonly id: string
  readonly name: string
  /** Where it is: its address. */
  readonly detail: string
}

export interface CrumbsProps {
  readonly servers: readonly CrumbServer[]
  /** The server in use, by its id. */
  readonly server: string | null
  readonly pickServer: (id: string) => void
  /** Leads to the machines screen outside a workspace (inside one it is the workspace's tab); none
   *  where the host has no way to it. */
  readonly manageServers?: () => void
  /** Adds a machine to the account ("Add Machine…"); none where the host cannot. */
  readonly addServer?: () => void
  /** Opens the machine in use's own sheet ("Manage Machine…": a phone's own server, its state,
   *  stop, remove, keys); none where the host has none. */
  readonly manageServer?: () => void
  /** The project open and its chats, when the workspace is shown. */
  readonly work: CrumbWork | null
  /** Another computer of the list, to show its projects and folders in the sheet of where the
   *  person works without turning the window to it: its own store, read from a connection of its
   *  own, and a project opened there turns the window to that computer. None where the host has
   *  no way to hold two; null for a computer it cannot show. */
  readonly browse?: (machine: string) => CrumbWork | null
  /** Where the person is when it is no project: "Connections". */
  readonly place?: string
}

export interface CrumbWork {
  readonly store: PageStore
  readonly folder: string
  readonly openProject: (path: string) => void
  /** Opens a folder of the machine as a project ("Open Folder…", as the app's menu has it). */
  readonly openFolder?: () => void
  /** The machine's folders, where the host walks them itself: the sheet shows them as a tree
   *  under the projects (`where-tree.tsx`) rather than `openFolder`'s way. */
  readonly folders?: FolderWay
  readonly closeProject?: () => void
}

/** How a host walks a machine's folders: where it starts, how a folder's folders are read (and,
 *  for a tree, its folders and files, `list`), the steps of a path and a folder's name; `note`
 *  says why it starts where it does, when that is not the person's own home. */
export interface FolderWay {
  readonly start: string
  readonly read: (path: string) => Promise<readonly WalkFolder[]>
  readonly list: (path: string) => Promise<FolderState>
  readonly steps: (path: string) => readonly WalkFolder[]
  readonly name: (path: string) => string
  readonly note?: string | undefined
}
