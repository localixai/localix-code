//! How the search's list is laid out: in sections by type, as a menu groups its items. Before
//! anything is typed, the project's sessions and the commands people start with; once something is typed, the best match on its own (Top Hit), then the rest by type, a
//! few of each. A scope (one type) lists more of it alone. The order of the sections is the order
//! the keyboard walks.
import { laidOut, type Section as Laid } from '@localix-code/view/search'
import { type Entry, type Found, type Scope, SCOPES } from './entries'

export type Section = Laid<Entry>

const STARTS = ['new-work-session', 'new-terminal', 'new-page', 'board', 'open-folder', 'settings']
const SCOPED = 12
const IDLE_SESSIONS = 5

function idle(all: readonly Entry[], scope: Scope | 'All'): Section[] {
  if (scope !== 'All')
    return [
      { title: scope, entries: all.filter((entry) => entry.scope === scope).slice(0, SCOPED) },
    ]
  const starts = STARTS.map((id) => all.find((entry) => entry.id === `c ${id}`)).filter(
    (entry): entry is Entry => !!entry,
  )
  return [
    {
      title: 'Sessions',
      entries: all.filter((entry) => entry.scope === 'Sessions').slice(0, IDLE_SESSIONS),
    },
    { title: 'Start', entries: starts },
  ]
}

/** The sections to draw, none of them empty. */
export function sections(
  all: readonly Entry[],
  found: readonly Found[],
  query: string,
  scope: Scope | 'All',
): Section[] {
  const laid = query.trim() ? laidOut(found, scope, SCOPES) : idle(all, scope)
  return laid.filter((section) => section.entries.length > 0)
}
