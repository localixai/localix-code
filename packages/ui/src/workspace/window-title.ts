/**
 * The window's title as a browser tab shows it: the product first, then where the person is, so
 * a row of tabs reads "Localix Code — alpha · Fix the login" and the product is never cut off.
 * The place follows the chat shown (`chatName`, the one name the crumbs, the chat's tab and a
 * phone's top line show too): its title, or the new session's number while it has none.
 */
import type { SessionRow } from '@localix-code/contracts'

import { inFolders } from '../lib/paths.ts'
import { sessionTitle } from '../lib/session-facts.ts'
import type { PageStore } from '../page/store.ts'
import { chatOf } from './route.ts'

const PRODUCT = 'Localix Code'

/** What the title is made of: the page's chats and the one shown. */
export interface TitleState {
  readonly sessions: readonly SessionRow[]
  readonly chosen: string | null
}

/**
 * The name of the session shown in the project `folder`: its title, "Untitled session" for one
 * without, and "New Session" while no started session is selected.
 */
export function chatName(state: TitleState, folder: string): string {
  if (state.chosen === null) return 'New Session'
  const mine = state.sessions.filter((row) => inFolders(row.cwd, [folder]))
  const chat = mine.find((row) => row.id === state.chosen)
  return chat ? sessionTitle(chat) : 'New Session'
}

/** The title for a project `folder` (none: the machine's name alone). */
export function windowTitle(state: TitleState, folder: string | null, machine: string): string {
  if (folder === null) return `${PRODUCT} — ${machine}`
  const project = folder.split('/').findLast(Boolean) ?? folder
  return `${PRODUCT} — ${project} · ${chatName(state, folder)}`
}

/** Keeps `document.title` to the window's title as the page's state changes. */
export function followWindowTitle(
  store: PageStore,
  folder: string | null,
  machine: string,
): () => void {
  const set = () => {
    const { view, route } = store.snapshot()
    const next = windowTitle({ sessions: view.sessions, chosen: chatOf(route) }, folder, machine)
    if (document.title !== next) document.title = next
  }
  set()
  return store.subscribe(set)
}
