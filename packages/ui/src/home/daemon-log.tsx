/**
 * The daemon's own log on the localixd panel: followed while it is shown (`daemon.log` on as it
 * opens, off as it closes), its last lines and every new one, the newest at the foot, kept in
 * view while the person has not scrolled up. Each line: its time, its level (a warning marked),
 * the event and its fields; a line the daemon did not write as an event, as text.
 */
import type { LogLineView, ViewState } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { useHost } from '../host.tsx'
import { Page } from './daemon-rows.tsx'

/** `10:42:07` from an ISO time; empty for none. */
export function clockOf(at: string | null): string {
  if (at === null) return ''
  const time = /T(\d{2}:\d{2}:\d{2})/.exec(at)
  return time?.[1] ?? ''
}

/** The fields as they read after the event: `key=value`, space apart. */
export function fieldsText(line: LogLineView): string {
  return Object.entries(line.fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ')
}

function Line({ line }: { readonly line: LogLineView }) {
  return (
    <li className="lx-daemon-line" data-level={line.level ?? undefined}>
      <span className="lx-daemon-line-at">{clockOf(line.at)}</span>
      <span className="lx-daemon-line-event">{line.event}</span>
      <span className="lx-daemon-line-fields">{fieldsText(line)}</span>
    </li>
  )
}

export function DaemonLog(props: { readonly state: ViewState; readonly back: () => void }) {
  const host = useHost()
  const { log } = props.state
  const list = useRef<HTMLOListElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    host.post({ type: 'daemon.log', on: true })
    return () => host.post({ type: 'daemon.log', on: false })
  }, [host])
  useEffect(() => {
    const at = list.current
    if (at && pinned.current) at.scrollTop = at.scrollHeight
  }, [log.lines])
  return (
    <Page title="Log" back={props.back}>
      {log.missed > 0 ? <p className="lx-dpage-said">{log.missed} lines not shown</p> : null}
      {log.lines.length === 0 ? (
        <p className="lx-dpage-said">{log.following ? 'Reading the log…' : 'No lines.'}</p>
      ) : (
        <ol
          ref={list}
          className="lx-daemon-lines"
          aria-live="polite"
          onScroll={(event) => {
            const at = event.currentTarget
            pinned.current = at.scrollHeight - at.scrollTop - at.clientHeight < 8
          }}
        >
          {log.lines.map((line, at) => (
            <Line key={at} line={line} />
          ))}
        </ol>
      )}
    </Page>
  )
}
