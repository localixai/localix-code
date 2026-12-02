//! What runs in the background of the chat's session, at the top of the composer's own frame, over
//! what is typed (`background.ts` says the rows): a subagent at work, a command left running, a
//! watch or another call that goes on. One is its own line; more fold into one line that counts
//! them and names the first, opened to a line each. A subagent's line opens its work, a call's the
//! Activity of the chain it is in; Stop shows on a subagent that offers it, as the line is pointed
//! at or focused. Each line goes as its work ends: the next state the session says has it no more.
import React, { memo, useState } from 'react'
import { Shimmer } from '../shared/motion'
import { nth } from '../shared/nth'
import type { WorkRow } from './background'
import { Icon } from './primitives'
import type { Entry } from './transcript'

type Kind = WorkRow['kind']

const GLYPH: Readonly<Record<Kind, string>> = { subagent: 'chat', command: 'terminal', watch: 'eye', other: 'run' }
const KIND: Readonly<Record<Kind, string>> = { subagent: 'Subagent', command: 'Command', watch: 'Watching', other: 'Background work' }

interface LineProps {
  readonly row: WorkRow
  readonly open: (row: WorkRow) => unknown
  readonly stop: (id: string) => unknown
}

/** The subagent a row is, if it is one. */
const subOf = (row: WorkRow): string | null => row.kind === 'subagent' ? row.sub : null
/** The chain a row's call is in, if it is a call's. */
const chainOf = (row: WorkRow): Entry['id'] | null => row.kind === 'subagent' ? null : row.chain

function Line({ row, open, stop }: LineProps) {
  const sub = subOf(row)
  const opens = Boolean(sub || chainOf(row))
  const said = `${KIND[row.kind]}: ${row.label}${row.detail ? `, ${row.detail}` : ''}`
  return <div className="sub-item">
    <button type="button" className="sub-line" disabled={!opens} onClick={() => open(row)}
      aria-label={opens ? `Open ${said}` : said} title={row.detail ? `${row.label}\n${row.detail}` : row.label}>
      <span className="sub-glyph" title={KIND[row.kind]}><Icon name={GLYPH[row.kind]} /></span>
      <span className="sub-name" data-code={'code' in row && row.code ? '' : undefined}><Shimmer>{row.label}</Shimmer></span>
      {row.detail && <span className="text" data-code={'detailCode' in row && row.detailCode ? '' : undefined}>{row.detail}</span>}
      {row.meta && <span className="sub-meta">{row.meta}</span>}
      {opens && <Icon name="right" className="sub-open" />}
    </button>
    {row.kind === 'subagent' && row.stoppable && sub && <button type="button" className="btn plain ico sub-stop" onClick={() => stop(sub)}
      title={`Stop ${row.label}`} aria-label={`Stop ${row.label}`}><Icon name="stop" /></button>}
  </div>
}

/** The session's background work over the composer; nothing when none runs. */
interface StripProps {
  readonly rows: readonly WorkRow[]
  readonly view: (id: string) => unknown
  readonly openActivity: (id: Entry['id']) => unknown
  readonly stop: (id: string) => unknown
}

export const BackgroundStrip = memo(function BackgroundStrip({ rows, view, openActivity, stop }: StripProps) {
  const [unfolded, setUnfolded] = useState(false)
  if (!rows.length) return null
  const open = (row: WorkRow) => {
    const sub = subOf(row)
    const chain = chainOf(row)
    return sub ? view(sub) : chain && openActivity(chain)
  }
  if (rows.length === 1) return <div className="sub-dock" role="group" aria-label="Background Work">
    <Line row={nth(rows, 0)} open={open} stop={stop} />
  </div>
  return <div className="sub-dock" role="group" aria-label="Background Work" data-open={unfolded ? '' : undefined}>
    <button type="button" className="sub-line sub-sum" aria-expanded={unfolded} onClick={() => setUnfolded((was) => !was)}
      title={unfolded ? 'Hide the background work' : 'Show the background work'}>
      <span className="sub-glyph"><Icon name="run" /></span>
      <span className="sub-name"><Shimmer>{rows.length} in background</Shimmer></span>
      {!unfolded && <span className="text">{rows.map((row) => row.label).join(', ')}</span>}
      <Icon name={unfolded ? 'down' : 'right'} className="sub-open" />
    </button>
    {unfolded && rows.map((row) => <Line key={row.key} row={row} open={open} stop={stop} />)}
  </div>
})
