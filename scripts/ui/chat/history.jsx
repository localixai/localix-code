//! Search retains its draft and keyed rows as localixd refreshes the project's history.
import React, { useState } from 'react'
import { IconButton } from '../shared/button'
import { usePanel } from './panel'
import { Icon } from './primitives'
import { Harness } from './settings'

export function ChatActions({ state, fresh }) {
  const panel = usePanel()
  const disabled = !state.linked || state.busy || state.switching || state.configuring
  return <div className="chat-actions tw:flex tw:shrink-0 tw:items-center tw:justify-end" role="group" aria-label="Conversation actions">
    <IconButton label="New Conversation" disabled={disabled} onClick={fresh}><Icon name="plus" /></IconButton>
    <IconButton id="history" label="Chat History"
      aria-haspopup="dialog" aria-expanded={panel.kind === 'history'} disabled={disabled}
      onClick={(e) => panel.toggle('history', e.currentTarget)}><Icon name="clock" /></IconButton>
  </div>
}

function when(at) {
  if (!at) return ''
  const date = new Date(at), now = new Date()
  if (now - date < 864e5 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  if (now - date < 6 * 864e5) return date.toLocaleDateString([], { weekday: 'short' })
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
const harness = (session) => session._meta?.['ai.localix/harness'] || {}

export function History({ state, open, close }) {
  const [query, setQuery] = useState('')
  const all = state.sessions.filter((s) => !(state.unsent && s.sessionId === state.session)).slice(0, 60)
  const q = query.trim().toLowerCase()
  const matches = all.filter((s) => [s.title || 'Untitled', harness(s).name || '']
    .some((text) => text.toLowerCase().includes(q)))
  const select = (s) => { close(true); open(s.sessionId, s.title) }
  return <>
    <label className="search"><Icon name="search" />
      <input type="search" placeholder="Search chats" aria-label="Search Chats" spellCheck={false} value={query}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
          if (!e.isComposing && e.key === 'Enter' && matches.length) select(matches[0])
        }} />
    </label>
    <div className="list" role="menu" aria-label="Project Chats">
      {matches.map((s) => {
        const on = s.sessionId === state.session
        const agent = harness(s)
        const live = s._meta?.['ai.localix/turn']?.state === 'running'
        return <button key={s.sessionId} type="button" role="menuitemradio" aria-checked={on}
          className={`row session${on ? ' on' : ''}`} title={s.title || 'Untitled'} onClick={() => select(s)}>
          <span className="ic"><Harness svg={state.icons[agent.id]} />
            {live && <span className="d" title="Working" aria-label="Working" />}</span>
          <span className="tx"><span className="n">{s.title || 'Untitled'}</span>
            <span className="u">{[agent.name, when(s.updatedAt)].filter(Boolean).join(' · ')}</span></span>
        </button>
      })}
      {!matches.length && <p className="none">{all.length ? 'No chat matches' : 'No chats in this project yet'}</p>}
    </div>
  </>
}
