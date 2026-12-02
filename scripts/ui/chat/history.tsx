//! The chat's corner: New Conversation, and History, the project's chats in the window's own
//! menu under its button. Each chat is a row of the menu: its title, and under it the agent and
//! when it last changed ("Working" while it answers); the one shown is checked. The system draws
//! it, so it has the window's glass, its keys and type-to-select.
import React, { memo, type ReactNode } from 'react'
import { IconButton } from '../shared/button'
import { Icon } from './primitives'
import type { Listed } from './protocol'

interface ActionsProps {
  readonly disabled: boolean
  readonly fresh: () => unknown
  readonly history: (anchor: HTMLButtonElement) => void
  readonly lead?: ReactNode
}

/** The bar over the chat: `lead` at its left (the trail of a view in place of the chat, set
 *  over the conversation's column), the corner's two actions at its right. */
export const ChatActions = memo(function ChatActions({ disabled, fresh, history, lead = null }: ActionsProps) {
  return <div className="chat-actions tw:flex tw:shrink-0 tw:items-center tw:justify-end">
    {lead}
    <div className="chat-tools" role="group" aria-label="Conversation actions">
      <IconButton label="New Conversation" disabled={disabled} onClick={fresh}><Icon name="plus" /></IconButton>
      <IconButton id="history" label="Chat History" aria-haspopup="menu" disabled={disabled}
        onClick={(e) => history(e.currentTarget)}><Icon name="clock" /></IconButton>
    </div>
  </div>
})

/** When a chat last changed, as short as reads: a time today, a weekday this week, else a date. */
export function when(at: string | number | null | undefined, now = new Date()): string {
  if (!at) return ''
  const date = new Date(at)
  if (now.getTime() - date.getTime() < 864e5 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  if (now.getTime() - date.getTime() < 6 * 864e5) return date.toLocaleDateString([], { weekday: 'short' })
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** The most chats the menu lists, newest first. */
export const shownChats = 30

/** What the history's menu is made from: the project's chats, the one shown, and whether it is
 *  a fresh chat not yet sent. */
export interface HistoryFacts {
  readonly sessions: readonly Listed[]
  readonly session: string | null
  readonly unsent: boolean
}

/** An entry of the chats' menu: a chat to open, or the one line that says there is none. */
export type HistoryEntry =
  | { readonly label: string; readonly off: true }
  | { readonly label: string; readonly detail: string | undefined; readonly marked: boolean; readonly run: () => void }

/**
 * The project's chats as the window's menu entries: newest first, the one in use checked, a
 * fresh chat not yet sent left out. `open(id, title)` moves the chat there.
 */
export function historyMenu({ sessions, session, unsent }: HistoryFacts, open: (id: string, title: string | null | undefined) => unknown): HistoryEntry[] {
  const chats = sessions.filter((s) => !(unsent && s.sessionId === session)).slice(0, shownChats)
  if (!chats.length) return [{ label: 'No History', off: true }]
  return chats.map((s) => {
    const live = s.turn?.state === 'running'
    const title = s.title || 'Untitled'
    return {
      label: title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title,
      detail: [s.harness?.name, live ? 'Working' : when(s.updatedAt)].filter(Boolean).join(' · ') || undefined,
      marked: s.sessionId === session,
      run: () => { if (s.sessionId !== session) open(s.sessionId, s.title) },
    }
  })
}
