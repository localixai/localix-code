/**
 * The daemon's own log on the machine's page (TERM-137, owner 2026-12-15: "a normal log, as
 * cluster logs are shown, scrolling, minimal"): a console in the page, no frame round it. Over the
 * lines one bar: Filter (every word of a line, case aside, its matches marked), Wrap (off: a long
 * line scrolls sideways, as the whole list does), Copy (the lines shown) and Follow, on while the
 * list stands at its newest line and kept there as lines come; scrolled up, Follow is off and
 * brings it back to the newest. The lines fill the page's height and scroll on their own: each its
 * time (quiet), a mark for a warning or an error (a glyph, not colour alone), its event and its
 * fields; a log over midnight says where each day starts. Followed while it is shown (`daemon.log`
 * on as it opens, off as it closes).
 */
import type { ViewState } from '@localix-code/contracts'
import { foldCase } from '@localix-code/view/search'
import type { ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { CopyButton } from '../controls/copy-command.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { Page } from './daemon-rows.tsx'
import type { LogRow } from './log-lines.ts'
import { copied, dayName, fieldsText, filtered, localZone, logRows } from './log-lines.ts'

/** `text` with each place it holds `query` marked, case aside. */
function marked(text: string, query: string): ReactNode {
  const asked = foldCase(query.trim())
  if (asked === '') return text
  const parts: ReactNode[] = []
  const lower = foldCase(text)
  let from = 0
  for (let at = lower.indexOf(asked); at >= 0; at = lower.indexOf(asked, from)) {
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + asked.length)}</mark>)
    from = at + asked.length
  }
  parts.push(text.slice(from))
  return parts
}

/** A warning's or an error's mark beside its event; nothing for the rest. */
const LEVEL_MARK: Readonly<Record<string, ReactNode>> = {
  warn: <Icon name="warn" size={12} />,
  error: <Icon name="warn" size={12} />,
}

type LineRow = Extract<LogRow, { kind: 'line' }>

function Line({ row, query }: { readonly row: LineRow; readonly query: string }) {
  const { line, clock } = row
  return (
    <li className="lx-dlog-line" data-level={line.level ?? undefined}>
      <span className="lx-dlog-at">{clock}</span>
      <span className="lx-dlog-mark">{LEVEL_MARK[line.level ?? ''] ?? null}</span>
      <span className="lx-dlog-words">
        <span className="lx-dlog-event">{marked(line.event, query)}</span>{' '}
        <span className="lx-dlog-fields">{marked(fieldsText(line), query)}</span>
      </span>
    </li>
  )
}

/** How each row is drawn, one entry per kind (LS-TYPE-3). */
const ROWS: {
  readonly [K in LogRow['kind']]: (row: Extract<LogRow, { kind: K }>, query: string) => ReactNode
} = {
  day: (row) => (
    <li key={`day-${row.day}`} className="lx-dlog-day">
      {dayName(row.day)}
    </li>
  ),
  line: (row, query) => <Line key={row.at} row={row} query={query} />,
}

const drawRow = (row: LogRow, query: string): ReactNode =>
  (ROWS[row.kind] as (row: LogRow, query: string) => ReactNode)(row, query)

/** The list kept at its newest line while it is followed, as lines come or wrap and as its room
 *  changes (a phone unfolded, its keyboard); a scroll up lets go, Follow takes it back. */
function useFollow(
  list: { readonly current: HTMLElement | null },
  shown: unknown,
  wrapped: boolean,
) {
  const [following, setFollowing] = useState(true)
  useLayoutEffect(() => {
    const at = list.current
    if (at === null || !following) return undefined
    const toEnd = () => {
      at.scrollTop = at.scrollHeight
    }
    toEnd()
    if (typeof ResizeObserver === 'undefined') return undefined
    const sizes = new ResizeObserver(toEnd)
    sizes.observe(at)
    return () => sizes.disconnect()
  }, [list, following, shown, wrapped])
  const scrolled = () => {
    const at = list.current
    if (at !== null) setFollowing(at.scrollHeight - at.scrollTop - at.clientHeight < 8)
  }
  return { following, scrolled, follow: () => setFollowing(true) }
}

export function DaemonLog(props: { readonly state: ViewState; readonly back: () => void }) {
  const host = useHost()
  const { log } = props.state
  const [query, setQuery] = useState('')
  const [wrap, setWrap] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const zone = localZone()
  const shown = filtered(log.lines, query, zone)
  const follow = useFollow(list, shown, wrap)
  useEffect(() => {
    host.post({ type: 'daemon.log', on: true })
    return () => host.post({ type: 'daemon.log', on: false })
  }, [host])
  const empty = log.lines.length === 0 ? (log.following ? 'Reading the log…' : 'No lines.') : null
  return (
    <Page title="Log" back={props.back} wide>
      <div className="lx-dlog">
        <div className="lx-dlog-bar" role="toolbar" aria-label="Log">
          <input
            className="lx-input lx-dlog-filter"
            type="search"
            placeholder="Filter"
            aria-label="Filter the log"
            value={query}
            spellCheck={false}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
          />
          <IconButton
            icon="wrap"
            label="Wrap Lines"
            aria-pressed={wrap}
            onClick={() => setWrap((now) => !now)}
          />
          <CopyButton
            text={() => copied(shown, zone)}
            label="Copy Lines"
            small={false}
            copy={(text) => host.post({ type: 'copy', text })}
          />
          <IconButton
            icon="arrow-down"
            label={follow.following ? 'Following' : 'Follow'}
            aria-pressed={follow.following}
            onClick={follow.follow}
          />
        </div>
        {log.missed > 0 ? (
          <p className="lx-dlog-said">{`${log.missed} earlier lines were not kept.`}</p>
        ) : null}
        {empty !== null || shown.length === 0 ? (
          <p className="lx-dlog-said">{empty ?? 'No lines match.'}</p>
        ) : (
          <ol
            ref={list}
            className="lx-dlog-lines"
            data-wrap={wrap ? '' : undefined}
            aria-live="polite"
            onScroll={follow.scrolled}
          >
            {logRows(shown, zone).map((row) => drawRow(row, query))}
          </ol>
        )}
      </div>
    </Page>
  )
}
