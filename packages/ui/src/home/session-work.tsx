/**
 * The session list as a workspace's side holds it, as the app's side does: a band with the search
 * in the band itself (no box; its line shows while typed in) and New Work Session at its end, then
 * one flat list of the project's sessions, the one shown filled and framed. A row's second line
 * says only what waits or works, and a quiet session leads with the chat's glyph, not its harness.
 */
import { NEW_WORK_SESSION } from '../workspace/keys.ts'
import type { RefObject } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'

/** What the workspace's side gives the list: how a session is added, and the one shown. */
export interface WorkSessions {
  readonly add: () => void
  readonly chosen: string | null
}

export function WorkBand(props: {
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly field: RefObject<HTMLInputElement | null> | undefined
  readonly add: () => void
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
          placeholder="Search sessions"
          aria-label="Search sessions"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
        />
      </label>
      <IconButton
        icon="plus"
        label={NEW_WORK_SESSION}
        title={NEW_WORK_SESSION}
        onClick={props.add}
      />
    </div>
  )
}
