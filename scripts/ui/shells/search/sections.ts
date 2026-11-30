//! How the search's list is laid out: in sections by type, as a menu groups its items. Before
//! anything is typed, the project's sessions, the commands people start with and the agents to
//! start; once something is typed, the best match on its own (Top Hit), then the rest by type, a
//! few of each. A scope (one type) lists more of it alone. The order of the sections is the order
//! the keyboard walks.
import { type Entry, type Found, type Scope, SCOPES } from './entries'

export interface Section { readonly title: string; readonly entries: readonly Entry[] }

const STARTS = ['new-work-session', 'new-terminal', 'new-page', 'board', 'open-folder', 'settings']
const EACH = 4
const SCOPED = 12
const IDLE_SESSIONS = 5

function idle(all: readonly Entry[], scope: Scope | 'All'): Section[] {
  if (scope !== 'All') return [{ title: scope, entries: all.filter((entry) => entry.scope === scope).slice(0, SCOPED) }]
  const starts = STARTS.map((id) => all.find((entry) => entry.id === `c ${id}`)).filter((entry): entry is Entry => !!entry)
  return [
    { title: 'Sessions', entries: all.filter((entry) => entry.scope === 'Sessions').slice(0, IDLE_SESSIONS) },
    { title: 'Start', entries: starts },
    { title: 'Agents', entries: all.filter((entry) => entry.scope === 'Agents') },
  ]
}

function typed(found: readonly Found[], scope: Scope | 'All'): Section[] {
  if (scope !== 'All') return [{ title: scope, entries: found.filter((entry) => entry.scope === scope).slice(0, SCOPED) }]
  const [top, ...rest] = found
  if (!top) return []
  return [
    { title: 'Top Hit', entries: [top] },
    ...SCOPES.map((one) => ({ title: one, entries: rest.filter((entry) => entry.scope === one).slice(0, EACH) })),
  ]
}

/** The sections to draw, none of them empty. */
export function sections(all: readonly Entry[], found: readonly Found[], query: string, scope: Scope | 'All'): Section[] {
  const laid = query.trim() ? typed(found, scope) : idle(all, scope)
  return laid.filter((section) => section.entries.length > 0)
}
