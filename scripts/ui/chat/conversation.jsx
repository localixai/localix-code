//! Keyed transcript entries keep a settled message in place while the next message streams. The
//! person's message shows its parts as chips; paths in an answer open where they point
//! (`path-link.jsx`). A new chat with nothing in it shows its start page (`start.jsx`).
import React, { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '@localix-ai/flowdown/react'
import { highlight } from '@localix-ai/flowdown/highlight'
import { Disclosure, Shimmer } from '../shared/motion'
import { SubagentRow } from './subagent-view'
import { groupActivity } from './activity'
import { errorSummary } from './errors'
import { Plan } from './plan'
import { Action, Icon } from './primitives'
import { ToolChain } from './tool-chain'
import { PartRow } from './context-row'
import { Live, Paths, keepFileUrls, pathComponents } from './path-link'
import { Start } from './start'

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

/** The person's message: its words, then its parts. */
function You({ entry }) {
  const paths = useContext(Paths)
  const parts = entry.parts || []
  return <div className="you">{entry.text.trim() ? entry.text : null}
    {parts.length > 0 && <PartRow parts={parts} glyphs={paths?.glyphs} folder={paths?.folder}
      reveal={paths ? paths.reveal : () => {}} show={paths?.show} />}
  </div>
}

const Entry = memo(function Entry({ entry, thinking, canRetry, retry }) {
  switch (entry.kind) {
    case 'turn': return <div className="turn"><You entry={entry} /></div>
    case 'you': return <You entry={entry} />
    case 'say': return <div className="say"><Live.Provider value={!!entry.live}>
      <Markdown html={false} highlight={highlight} caret streaming={entry.live} components={pathComponents}
        urlTransform={keepFileUrls}>{entry.text}</Markdown>
    </Live.Provider></div>
    case 'think': return <Disclosure className="fold think" summary={<>
      <span>{thinking ? 'Thinking' : 'Thought'}</span><Icon name="right" className="chev" /></>}><div className="body">{entry.text.trim()}</div></Disclosure>
    case 'plan': return <Plan entries={entry.entries} />
    case 'end': return <End entry={entry} canRetry={canRetry} retry={retry} />
    case 'sub': return <div className="tool"><SubagentRow id={entry.sub} /></div>
  }
})

function Working({ started }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [started])
  const duration = elapsed < 60 ? `${elapsed}s` : `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`
  return <div className="working"><Shimmer>Working{elapsed >= 3 ? ` · ${duration}` : ''}</Shimmer></div>
}

/** The transcript. It sticks to its foot while the person has not scrolled away: the log's own
 *  size changes say when, at most once a frame, and nothing reads the layout per chunk. */
export const Conversation = memo(function Conversation({ entries, busy, linked, switching, status, asks, thread,
  started, retry, openLink, paths, start }) {
  const scroller = useRef(null)
  const log = useRef(null)
  const follow = useRef(true)
  const grouped = useRef([])
  const track = useCallback(() => {
    const box = scroller.current
    follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 160
  }, [])
  useLayoutEffect(() => {
    follow.current = true
    scroller.current.scrollTop = scroller.current.scrollHeight
  }, [thread])
  useEffect(() => {
    const box = scroller.current
    const observer = new ResizeObserver(() => { if (follow.current) box.scrollTop = box.scrollHeight })
    observer.observe(log.current)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const groups = useMemo(() => (grouped.current = groupActivity(entries, grouped.current)), [entries])
  const askedIds = useMemo(() => new Set(asks.map((ask) => ask.toolCall?.toolCallId)), [asks])
  const turn = groups.findLastIndex((entry) => entry.kind === 'turn' || entry.kind === 'you')
  const last = groups.at(-1)
  const reportsWork = last?.kind === 'chain' || (last?.kind === 'think' && last.live)
  const retryId = !busy && linked && entries.at(-1)?.id
  // A log is read out as it settles: while a reply streams it is busy, and nothing is announced.
  return <Paths.Provider value={paths}><div id="scroll" ref={scroller} onScroll={track}>
    <section id="log" ref={log} role="log" aria-label="Conversation" aria-busy={busy} onClick={(event) => {
      const anchor = event.target.closest?.('a[href]')
      if (anchor) { event.preventDefault(); if (/^https?:\/\//.test(anchor.href)) openLink(anchor.href) }
    }}>
      {!entries.length && start && linked && !switching && !status && <Start {...start} />}
      {groups.map((entry, index) => entry.kind === 'chain' ? <ToolChain key={entry.id} id={entry.id} steps={entry.steps}
        running={busy && index > turn} latest={busy && entry === last}
        askedIds={askedIds} /> : <Entry key={entry.id} entry={entry}
        thinking={entry.kind === 'think' && entry.live && busy}
        canRetry={entry.kind === 'end' && entry.id === retryId} retry={retry} />)}
      {busy && !reportsWork && <Working started={started} />}
    </section>
  </div></Paths.Provider>
})
