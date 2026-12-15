/**
 * The new chat a project's list shows first (`home/session-draft.tsx`): while the route is the new
 * chat, its name as the tab and the crumbs say it (`chatName`), and the way back to it. None on a
 * chat that exists, or with no project open (a list of every project's chats).
 */
import type { Route, SessionRow } from '@localix-code/contracts'

import type { DraftChat } from '../home/session-draft.tsx'
import { chatOf } from './route.ts'
import { chatName } from './window-title.ts'

export function draftChat(
  at: { readonly route: Route; readonly sessions: readonly SessionRow[]; readonly folder: string },
  open: () => void,
): DraftChat | null {
  if (at.folder === '' || chatOf(at.route) !== null) return null
  return { name: chatName({ sessions: at.sessions, chosen: null }, at.folder), open }
}
