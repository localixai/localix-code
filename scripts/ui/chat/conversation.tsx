//! Keyed transcript entries keep a settled message in place while the next message streams. The
//! person's message shows its parts as chips; paths in an answer open where they point
//! (`path-link.tsx`). A new chat with nothing in it shows its start page (`start.tsx`).
import React, { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '@localix-ai/flowdown/react'
import { highlight } from '@localix-ai/flowdown/highlight'
import { Disclosure, Shimmer } from '../shared/motion'
import { SubagentRow } from './subagent-view'
import { groupActivity, isChain, type Group } from './activity'
import type { Status } from './chat-state'
import type { Ref } from './prompt-blocks'
import type { Ask } from './protocol'
import type { Entry as TranscriptEntry } from './transcript'
import { errorSummary } from './errors'
import { Plan } from './plan'
import { Action, Icon } from './primitives'
import { ToolChain } from './tool-chain'
import { PartRow } from './context-row'
import { Live, Paths, keepFileUrls, pathComponents, type PathsValue } from './path-link'
import { Start, type StartProps } from './start'

/** An entry of a kind, as the transcript keeps it. */
type Of<K extends TranscriptEntry['kind']> = Extract<TranscriptEntry, { kind: K }>
/** Runs a turn's retry, when it is still the one to run. */
type Retry = (fn: () => unknown) => void

function End({ entry, canRetry, retry }: { entry: Of<'end'>; canRetry: boolean; retry: Retry }) {
  const summary = entry.detail && errorSummary(entry.detail)
  return <div className="end" role="note">
    <div className="line">
      <Icon name="warn" />
      <span className="label">{entry.label}</span>
    </div>
    {summary && <p className="end-detail">{summary}</p>}
    {entry.detail && summary !== entry.detail && <details><summary>Error details</summary><pre>{entry.detail}</pre></details>}
    {canRetry && entry.retry && <Action label="Retry" icon="retry" run={() => { if (entry.retry) retry(entry.retry) }} />}
  </div>
}

/** The person's message: its words, then its parts. */
function You({ entry }: { entry: { readonly text: string; readonly parts?: readonly Ref[] | undefined } }) {
  const paths = useContext(Paths)
  const parts = entry.parts || []
  return <div className="you">{entry.text.trim() ? entry.text : null}
    {parts.length > 0 && <PartRow parts={parts} glyphs={paths?.glyphs} folder={paths?.folder}
      reveal={paths ? paths.reveal : () => {}} show={paths?.show} />}
  </div>
}

interface EntryProps {
  readonly entry: TranscriptEntry
  readonly thinking: boolean
  readonly canRetry: boolean
  readonly retry: Retry
}

const Entry = memo(function Entry({ entry, thinking, canRetry, retry }: EntryProps) {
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
    // A call is a step of a chain, which is drawn as one (`ToolChain`).
    case 'tool': return null
  }
})

function Working({ started }: { started: number }) {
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
interface ConversationProps {
  readonly entries: readonly TranscriptEntry[]
  readonly busy: boolean
  readonly linked: boolean
  readonly switching: boolean
  readonly status: Status | null
  readonly asks: readonly Ask[]
  /** The chat shown: a new one scrolls to its foot. */
  readonly thread: number
  /** When the turn at work began. */
  readonly started: number
  readonly retry: Retry
  readonly openLink: (url: string) => void
  readonly paths: PathsValue
  /** The start page, where the chat may show one. */
  readonly start: StartProps | null
}

export const Conversation = memo(function Conversation({ entries, busy, linked, switching, status, asks, thread,
  started, retry, openLink, paths, start }: ConversationProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLElement>(null)
  const follow = useRef(true)
  const grouped = useRef<Group<TranscriptEntry>[]>([])
  const track = useCallback(() => {
    const box = scroller.current
    if (!box) return
    follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 160
  }, [])
  useLayoutEffect(() => {
    follow.current = true
    const box = scroller.current
    if (box) box.scrollTop = box.scrollHeight
  }, [thread])
  useEffect(() => {
    const box = scroller.current
    const shown = log.current
    if (!box || !shown) return
    const observer = new ResizeObserver(() => { if (follow.current) box.scrollTop = box.scrollHeight })
    observer.observe(shown)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const groups = useMemo(() => (grouped.current = groupActivity(entries, grouped.current)), [entries])
  const askedIds = useMemo(() => new Set(asks.map((ask) => ask.toolCall.toolCallId)), [asks])
  const turn = groups.findLastIndex((entry) => entry.kind === 'turn' || entry.kind === 'you')
  const last = groups.at(-1)
  const reportsWork = last?.kind === 'chain' || (last?.kind === 'think' && 'live' in last && last.live)
  const retryId = !busy && linked && entries.at(-1)?.id
  // A log is read out as it settles: while a reply streams it is busy, and nothing is announced.
  return <Paths.Provider value={paths}><div id="scroll" ref={scroller} onScroll={track}>
    <section id="log" ref={log} role="log" aria-label="Conversation" aria-busy={busy} onClick={(event) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (anchor) {
        event.preventDefault()
        if (anchor instanceof HTMLAnchorElement && /^https?:\/\//.test(anchor.href)) openLink(anchor.href)
      }
    }}>
      {!entries.length && start && linked && !switching && !status && <Start {...start} />}
      {groups.map((entry, index) => isChain(entry) ? <ToolChain key={entry.id} id={entry.id} steps={entry.steps}
        running={busy && index > turn} latest={busy && entry === last}
        askedIds={askedIds} /> : <Entry key={entry.id} entry={entry}
        thinking={entry.kind === 'think' && !!entry.live && busy}
        canRetry={entry.kind === 'end' && entry.id === retryId} retry={retry} />)}
      {busy && !reportsWork && <Working started={started} />}
    </section>
  </div></Paths.Provider>
})
