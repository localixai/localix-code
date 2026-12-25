/**
 * The session list as a workspace's side holds it, as the app's side does: a band with the search
 * in the band itself (no box; its line shows while typed in) and New Work Session at its end, then
 * one flat list of the project's sessions, the one shown filled and framed. A row leads
 * with its harness's mark, a spinner while it works, and says a second line only while it waits.
 */
import type { ReactNode, RefObject } from 'react'

import { Icon } from '../icons/icon.tsx'

/** What the workspace's side gives the list: how a session is added, and the one shown. */
export interface WorkSessions {
  readonly add: () => void
  readonly chosen: string | null
}

/** The band over a list of the side, the devices' too: its search, and what adds to it. */
export function WorkBand(props: {
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly field?: RefObject<HTMLInputElement | null> | undefined
  /** What the field looks through: `Search sessions`. */
  readonly label: string
  readonly add: ReactNode
}) {
  const { query, setQuery } = props
  return (
    <div className="lx-work-band">
      <label className="lx-work-search">
        <Icon name="search" size={13} />
        <input
          ref={props.field}
          type="search"
          value={query}
          placeholder={props.label}
          aria-label={props.label}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
        />
      </label>
      {props.add}
    </div>
  )
}
