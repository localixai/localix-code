/**
 * The new session a project's list shows first (`home/session-draft.tsx`): its name as the tab
 * and crumbs say it (`chatName`), a neutral icon and concise detail line reflecting any open
 * terminals, pages, or tabs while no agent chat has started yet, whether it is shown, and the way
 * back to it. It is listed while it is shown, and while another session is shown as long as it
 * holds unsent words or open documents (`new-work.ts`), so they are one press away. None with no
 * project open (a list of every project's sessions).
 */
import type { Route, SessionRow } from '@localix-code/contracts'

import type { DraftChat, DraftIcon } from '../home/session-draft.tsx'
import type { Doc } from './docs.ts'
import { pageOf, terminalOf } from './docs.ts'
import { chatOf } from './route.ts'
import { chatName } from './window-title.ts'

const NO_NAMES: ReadonlyMap<string, string> = new Map()

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** Neutral glyph for an unstarted session: terminal-only, browser-only, else the session mark. */
export function draftIconOf(docs: readonly Doc[]): DraftIcon {
  if (docs.length === 0) return 'chat'
  if (docs.every((doc) => terminalOf(doc) !== null)) return 'terminal'
  if (docs.every((doc) => pageOf(doc) !== null)) return 'globe'
  return 'chat'
}

/** Concise detail line for an unstarted session holding open terminals, pages, or files. */
export function draftDetailOf(
  docs: readonly Doc[],
  names: ReadonlyMap<string, string> = NO_NAMES,
): string | undefined {
  if (docs.length === 0) return undefined
  const terminals = docs.map(terminalOf).filter((id): id is string => id !== null)
  const pages = docs.filter((doc) => pageOf(doc) !== null)
  const others = docs.length - terminals.length - pages.length
  if (others === 0 && pages.length === 0 && terminals.length === 1) {
    const [only] = terminals
    return only ? (names.get(only) ?? '1 terminal') : '1 terminal'
  }
  const parts: string[] = []
  if (terminals.length > 0) parts.push(plural(terminals.length, 'terminal'))
  if (pages.length > 0) parts.push(plural(pages.length, 'page'))
  if (others > 0) parts.push(plural(others, 'tab'))
  return parts.join(' · ')
}

export function draftChat(
  at: {
    readonly route: Route
    readonly sessions: readonly SessionRow[]
    readonly folder: string
    /** Whether the new session holds something (`newWorkHolds`). */
    readonly holds: boolean
    /** Open documents held by the new session, for its icon and detail line. */
    readonly docs?: readonly Doc[] | undefined
    /** Names of open terminals and pages by id (`useTabNames`). */
    readonly names?: ReadonlyMap<string, string> | undefined
  },
  open: () => void,
): DraftChat | null {
  const shown = chatOf(at.route) === null
  if (at.folder === '' || (!shown && !at.holds)) return null
  const docs = at.docs ?? []
  const detail = draftDetailOf(docs, at.names)
  return {
    name: chatName({ sessions: at.sessions, chosen: null }, at.folder),
    shown,
    open,
    icon: draftIconOf(docs),
    ...(detail === undefined ? {} : { detail }),
  }
}
