/**
 * The project's last chats, told to a host that offers them outside the window (docs/ui.md
 * "Menus, suggestions and notices"): the menu of the app's icon in the Mac's Dock and under a long
 * press on a phone's, after New Session. In the order of the side's list, the person's last
 * written first; told again only when what is shown of them changes. The list stays as it was
 * while the computer is not linked: the icon is pressed most when the window is not there.
 */
import type { SessionId, SessionRow, ViewState } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { chatsOfProject } from './chat-project.ts'

export interface RecentChat {
  readonly id: SessionId
  readonly title: string
}

/** The most an icon's menu names: past it the launchers cut the list. */
const MOST = 3

const byOrder = (a: SessionRow, b: SessionRow): number => b.orderAt - a.orderAt

/** The last chats of the project shown, those with a title; the others say nothing in a menu. */
export function recentChats(view: ViewState): readonly RecentChat[] {
  const mine = view.workspace.folders.flatMap((folder) =>
    chatsOfProject(view.sessions, folder.path, view.projects),
  )
  return [...new Set(mine)]
    .filter((row) => row.title.trim() !== '')
    .toSorted(byOrder)
    .slice(0, MOST)
    .map((row) => ({ id: row.id, title: row.title.trim() }))
}

/** Tells `tell` the last chats once the list is whole, and at each change; returns the stop. */
export function followRecents(
  store: PageStore,
  tell: (now: readonly RecentChat[]) => void,
): () => void {
  let told: string | null = null
  const again = () => {
    const { view } = store.snapshot()
    if (view.listing !== 'complete') return
    const now = recentChats(view)
    const said = JSON.stringify(now)
    if (said === told) return
    told = said
    tell(now)
  }
  again()
  return store.subscribe(again)
}
