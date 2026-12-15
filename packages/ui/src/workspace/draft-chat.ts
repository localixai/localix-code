/**
 * The new chat a project's list shows first (`home/session-draft.tsx`): its name as the tab and the
 * crumbs say it (`chatName`), whether it is the one shown, and the way back to it. It is listed
 * while it is shown, and while another chat is shown as long as it holds unsent words or open
 * documents (`new-work.ts`), so they are one press away. None with no project open (a list of
 * every project's chats).
 */
import type { Route, SessionRow } from '@localix-code/contracts'

import type { DraftChat } from '../home/session-draft.tsx'
import { chatOf } from './route.ts'
import { chatName } from './window-title.ts'

export function draftChat(
  at: {
    readonly route: Route
    readonly sessions: readonly SessionRow[]
    readonly folder: string
    /** Whether the new work session holds something (`newWorkHolds`). */
    readonly holds: boolean
  },
  open: () => void,
): DraftChat | null {
  const shown = chatOf(at.route) === null
  if (at.folder === '' || (!shown && !at.holds)) return null
  return { name: chatName({ sessions: at.sessions, chosen: null }, at.folder), shown, open }
}
