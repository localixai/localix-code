//! The chat's corner: New Conversation, and History, the project's chats in the window's own
//! menu under its button. Each chat is a row of the menu: its title, and under it the agent and
//! when it last changed ("Working" while it answers); the one shown is checked. The system draws
//! it, so it has the window's glass, its keys and type-to-select.
import React, { memo } from 'react'
import { IconButton } from '../shared/button'
import { Icon } from './primitives'

/** The bar over the chat: `lead` at its left (the trail of a view in place of the chat, set
 *  over the conversation's column), the corner's two actions at its right. */
export const ChatActions = memo(function ChatActions({ disabled, fresh, history, lead = null }) {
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
export function when(at, now = new Date()) {
  if (!at) return ''
  const date = new Date(at)
  if (now - date < 864e5 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  if (now - date < 6 * 864e5) return date.toLocaleDateString([], { weekday: 'short' })
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** The most chats the menu lists, newest first. */
export const shownChats = 30
const harness = (session) => session._meta?.['ai.localix/harness'] || {}

/**
 * The project's chats as the window's menu entries: newest first, the one in use checked, a
 * fresh chat not yet sent left out. `open(id, title)` moves the chat there.
 */
export function historyMenu({ sessions, session, unsent }, open) {
  const chats = sessions.filter((s) => !(unsent && s.sessionId === session)).slice(0, shownChats)
  if (!chats.length) return [{ label: 'No History', off: true }]
  return chats.map((s) => {
    const live = s._meta?.['ai.localix/turn']?.state === 'running'
    const title = s.title || 'Untitled'
    return {
      label: title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title,
      detail: [harness(s).name, live ? 'Working' : when(s.updatedAt)].filter(Boolean).join(' · ') || undefined,
      marked: s.sessionId === session,
      run: () => { if (s.sessionId !== session) open(s.sessionId, s.title) },
    }
  })
}
