//! Keyed transcript entries keep a settled message in place while the next message streams.
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '@localix-ai/flowdown/react'
import { highlight } from '@localix-ai/flowdown/highlight'
import { Disclosure, Shimmer } from '../shared/motion'
import { groupActivity } from './activity'
import { errorSummary } from './errors'
import { Plan } from './plan'
import { Action, Icon } from './primitives'
import { ToolChain } from './tool-chain'

function End({ entry, canRetry, retry }) {
  const summary = entry.detail && errorSummary(entry.detail)
  return <div className="end" role="note">
    <div className="line">
      <Icon name="warn" />
      <span className="label">{entry.label}</span>
    </div>
    {summary && <p className="end-detail">{summary}</p>}
    {entry.detail && summary !== entry.detail && <details><summary>Error details</summary><pre>{entry.detail}</pre></details>}
    {canRetry && entry.retry && <Action label="Retry" icon="retry" run={() => retry(entry.retry)} />}
  </div>
}

const Entry = memo(function Entry({ entry, thinking, canRetry, retry }) {
  switch (entry.kind) {
    case 'turn': return <div className="turn"><div className="you">{entry.text}</div></div>
    case 'you': return <div className="you">{entry.text}</div>
    case 'say': return <div className="say">
      <Markdown html={false} highlight={highlight} caret streaming={entry.live}>{entry.text}</Markdown>
    </div>
    case 'think': return <Disclosure className="fold think" summary={<><Icon name="right" className="chev" />
      <span>{thinking ? 'Thinking' : 'Thought'}</span></>}><div className="body">{entry.text.trim()}</div></Disclosure>
    case 'plan': return <Plan entries={entry.entries} />
    case 'end': return <End entry={entry} canRetry={canRetry} retry={retry} />
  }
})

function Working({ started }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [started])
  const duration = elapsed < 60 ? `${elapsed}s` : `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`
  return <div className="working"><span className="spin" /><Shimmer>Working{elapsed >= 3 && ` · ${duration}`}</Shimmer></div>
}

export function Conversation({ state, retry, openLink }) {
  const scroller = useRef(null)
  const follow = useRef(true)
  const track = () => {
    const box = scroller.current
    follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 160
  }
  useLayoutEffect(() => { follow.current = true }, [state.thread])
  useLayoutEffect(() => {
    const box = scroller.current
    if (follow.current) box.scrollTop = box.scrollHeight
  }, [state.entries, state.busy, state.asks, state.status, state.switching])
  const groups = useMemo(() => groupActivity(state.entries), [state.entries])
  const askedIds = useMemo(() => new Set(state.asks.map((ask) => ask.toolCall?.toolCallId)), [state.asks])
  const turn = groups.findLastIndex((entry) => entry.kind === 'turn' || entry.kind === 'you')
  const last = groups.at(-1)
  const reportsWork = last?.kind === 'chain' || (last?.kind === 'think' && last.live)
  const retryId = !state.busy && state.linked && state.entries.at(-1)?.id
  return <div id="scroll" ref={scroller} onScroll={track}>
    <section id="log" aria-live="polite" onClick={(event) => {
      const anchor = event.target.closest?.('a[href]')
      if (anchor) { event.preventDefault(); if (/^https?:\/\//.test(anchor.href)) openLink(anchor.href) }
    }}>
      {!state.entries.length && state.linked && !state.switching && !state.status &&
        <p className="empty-chat">No messages yet</p>}
      {groups.map((entry, index) => entry.kind === 'chain' ? <ToolChain key={entry.id} steps={entry.steps}
        running={state.busy && index > turn} latest={state.busy && entry === last}
        askedIds={askedIds} holdPlace={track} /> : <Entry key={entry.id} entry={entry}
        thinking={entry.kind === 'think' && entry.live && state.busy}
        canRetry={entry.kind === 'end' && entry.id === retryId} retry={retry} />)}
      {state.busy && !reportsWork && <Working started={state.started} />}
    </section>
  </div>
}
