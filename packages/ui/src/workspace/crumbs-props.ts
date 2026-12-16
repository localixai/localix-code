/**
 * What the crumbs are given, by both of their faces: the head's line (`crumbs.tsx`) and the phone
 * drawer's switch (`place-rows.tsx`), whose menus `place-entries.tsx` builds.
 */
import type { PageStore } from '../page/store.ts'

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
  /** Where the person is when it is no project: "Connections". */
  readonly place?: string
}

export interface CrumbWork {
  readonly store: PageStore
  readonly folder: string
  readonly openProject: (path: string) => void
  /** Opens a folder of the machine as a project ("Open Folder…", as the app's menu has it). */
  readonly openFolder?: () => void
  readonly closeProject?: () => void
}
