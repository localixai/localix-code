/**
 * Which project a chat is of: the deepest of the machine's projects that holds its folder. Every
 * list of a project's chats goes by it (`chatsOfProject`).
 *
 * A chat chosen in a window with no project open brings its project with it. The side's list,
 * Chat History and the palette each only go to the chat's route; here, once the route is a chat
 * the machine lists and no project is open, the window opens the chat's project with that chat in
 * front (the host's `openProject`, which carries the chat into the project's window). In a
 * project nothing happens: what is in front is always of the project shown.
 */
import { useEffect } from 'react'

import type { ProjectRow, SessionRow } from '@localix-code/contracts'

import { inFolders } from '../lib/paths.ts'
import type { PageStore } from '../page/store.ts'
import { afterBack } from './phone-back.ts'
import { chatOf } from './route.ts'
import { usePageSelector } from './snapshot.ts'

/** The host's way to open a project, the chat to show there given where there is one. */
export type OpenProject = (path: string, chat?: string) => void

/** The project a chat runs in: the deepest of the machine's projects whose folder holds the
 *  chat's, else the chat's own folder. */
export function projectOfChat(cwd: string, projects: readonly Pick<ProjectRow, 'path'>[]): string {
  const holding = projects.filter((project) => inFolders(cwd, [project.path]))
  const deepest = holding.toSorted((a, b) => b.path.length - a.path.length)[0]
  return deepest?.path ?? cwd
}

/** The chats of the project at `folder`, none of a project opened inside it: those are listed in
 *  their own. */
export function chatsOfProject(
  sessions: readonly SessionRow[],
  folder: string,
  projects: readonly Pick<ProjectRow, 'path'>[],
): readonly SessionRow[] {
  // Of the projects around a chat only those inside this one can be deeper than it.
  const inside = projects
    .map((project) => project.path)
    .filter((path) => inFolders(path, [folder]) && !inFolders(folder, [path]))
  return sessions.filter((row) => inFolders(row.cwd, [folder]) && !inFolders(row.cwd, inside))
}

export function useChatBringsProject(
  store: PageStore,
  folder: string,
  open: OpenProject | undefined,
): void {
  // The side that holds this is drawn again by what it reads: the chats and projects listed, never
  // a word streamed into a chat.
  const { route, sessions, projects } = usePageSelector(store, (snap) => ({
    route: snap.route,
    sessions: snap.view.sessions,
    projects: snap.view.projects,
  }))
  const chosen = chatOf(route)
  // The row of the chat chosen, once the machine lists it, while no project is open.
  const row =
    folder === '' && chosen !== null ? sessions.find((each) => each.id === chosen) : undefined
  const path = row && row.cwd !== '' ? projectOfChat(row.cwd, projects) : null
  useEffect(() => {
    if (path === null || chosen === null) return undefined
    // A phone's drawer the chat was pressed in gives its own step of the history back first
    // (`phone-back.ts`): a project's address written under that step is lost with it.
    let asked = true
    afterBack(() => {
      if (asked) open?.(path, chosen)
    })
    return () => {
      asked = false
    }
  }, [path, chosen, open])
}
