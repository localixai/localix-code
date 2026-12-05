/**
 * The session list: a search field (or the host's, given as `query`), which folders it shows (by default only chats whose folder
 * lies in the workspace, with a quiet switch to every folder, remembered by the page), then the
 * chats grouped by day, newest first. With a daemon that knows a thousand chats, only the first
 * ones are drawn and "Show more" draws the next; search narrows the shown set. An empty workspace
 * offers to start its first chat.
 */
import type { HarnessView, Listing, SessionRow as Row } from '@localix-code/contracts'
import { useMemo, useState } from 'react'

import { SkeletonRows } from '../controls/skeleton.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { inFolders, matchesQuery } from '../lib/paths.ts'
import { groupByDay } from '../lib/time.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useClock } from '../motion/use-clock.ts'
import { SessionGroups } from './session-groups.tsx'

/** The page preference that shows chats of every folder. */
const ALL_FOLDERS = 'sessions.allFolders'
/** Rows drawn at first, and added by each "Show more". */
const PAGE = 80

export interface SessionListProps {
  readonly rows: readonly Row[]
  readonly listing: Listing
  readonly harnesses: readonly HarnessView[]
  readonly folders: readonly string[]
  readonly open: (row: Row) => void
  /** Starts a chat in the workspace; null when the device may not. */
  readonly start: (() => void) | null
  /**
   * The search, when the host draws its field elsewhere (the phone's drawer keeps it at its top);
   * absent, the list draws its own field above the chats.
   */
  readonly query?: string | undefined
}

function Search(props: { readonly query: string; readonly setQuery: (query: string) => void }) {
  const { query, setQuery } = props
  return (
    <label className="lx-search">
      <Icon name="search" />
      <input
        type="search"
        value={query}
        placeholder="Search chats"
        aria-label="Search chats"
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
      />
    </label>
  )
}

function Scope(props: {
  readonly all: boolean
  readonly hidden: number
  readonly toggle: () => void
}) {
  const { all, hidden, toggle } = props
  return (
    <p className="lx-scope">
      <span>{all ? 'All folders' : 'This workspace'}</span>
      <button type="button" className="lx-link-button" aria-pressed={all} onClick={toggle}>
        {all ? 'Only this workspace' : `Show all folders${hidden > 0 ? ` (${hidden} more)` : ''}`}
      </button>
    </p>
  )
}

function EmptyWorkspace({
  start,
  showAll,
}: {
  readonly start: (() => void) | null
  readonly showAll: () => void
}) {
  return (
    <div className="lx-empty-list">
      <p className="lx-quiet">No chats in this workspace yet.</p>
      <div className="lx-empty-actions">
        {start ? (
          <button type="button" className="lx-button lx-button-ink" onClick={start}>
            <Icon name="plus" />
            <span className="lx-button-label">Start the first one</span>
          </button>
        ) : null}
        <button type="button" className="lx-button lx-button-quiet" onClick={showAll}>
          <span className="lx-button-label">Show all folders</span>
        </button>
      </div>
    </div>
  )
}

interface NotesProps {
  /** The query that found nothing, or empty. */
  readonly query: string
  readonly empty: 'all' | 'workspace' | null
  readonly partial: boolean
  readonly start: (() => void) | null
  readonly showAll: () => void
}

/** What the list says under its rows: nothing found, nothing yet, more on its way. */
function ListNotes({ query, empty, partial, start, showAll }: NotesProps) {
  return (
    <>
      {query ? (
        <p className="lx-quiet lx-list-note" data-empty="">
          No chats match “{query}”.
        </p>
      ) : null}
      {empty === 'workspace' ? <EmptyWorkspace start={start} showAll={showAll} /> : null}
      {empty === 'all' ? (
        <p className="lx-quiet lx-list-note" data-empty="">
          No chats yet.
        </p>
      ) : null}
      {partial ? (
        <p className="lx-quiet lx-list-note">
          <ShimmerText>Loading more chats</ShimmerText>
        </p>
      ) : null}
    </>
  )
}

/** The rows a scope shows, and how many the workspace scope leaves out. */
function useScoped(rows: readonly Row[], folders: readonly string[]) {
  const host = useHost()
  const [all, setAll] = useState(() => host.readFlag(ALL_FOLDERS))
  const scoped = folders.length > 0
  const inside = useMemo(
    () => (scoped ? rows.filter((row) => inFolders(row.cwd, folders)) : rows),
    [rows, folders, scoped],
  )
  const setScope = (next: boolean) => {
    setAll(next)
    host.writeFlag(ALL_FOLDERS, next)
  }
  return {
    all: all || !scoped,
    scoped,
    shown: all || !scoped ? rows : inside,
    hidden: rows.length - inside.length,
    setScope,
  }
}

/** The search: the host's when it gives one, else the list's own, with its own field. */
function useQuery(given: string | undefined) {
  const [own, setQuery] = useState('')
  return { query: given ?? own, setQuery, ownField: given === undefined }
}

export function SessionList(props: SessionListProps) {
  const { rows, listing, harnesses, folders, open, start } = props
  const { query, setQuery, ownField } = useQuery(props.query)
  const [limit, setLimit] = useState(PAGE)
  const now = useClock(false)
  const scope = useScoped(rows, folders)
  const found = useMemo(
    () =>
      scope.shown.filter((row) => matchesQuery(query, row.title, row.cwd, row.harness?.name ?? '')),
    [scope.shown, query],
  )
  const groups = useMemo(
    () => groupByDay(found.slice(0, limit), (row) => row.updatedAt, now),
    [found, limit, now],
  )
  const loading = listing === 'loading' && rows.length === 0
  const emptyHere = !loading && !query && found.length === 0 && listing !== 'loading'
  return (
    <section className="lx-sessions" aria-label="Chats">
      {rows.length > 0 && ownField ? <Search query={query} setQuery={setQuery} /> : null}
      {scope.scoped && rows.length > 0 ? (
        <Scope all={scope.all} hidden={scope.hidden} toggle={() => scope.setScope(!scope.all)} />
      ) : null}
      {loading ? <SkeletonRows count={6} /> : null}
      <SessionGroups
        groups={groups}
        harnesses={harnesses}
        now={now}
        open={open}
        showFolder={scope.all || folders.length > 1}
      />
      {found.length > limit ? (
        <button
          type="button"
          className="lx-link-button lx-show-more"
          onClick={() => setLimit(limit + PAGE * 2)}
        >
          Show more ({found.length - limit})
        </button>
      ) : null}
      <ListNotes
        query={found.length === 0 ? query : ''}
        empty={emptyHere ? (scope.all ? 'all' : 'workspace') : null}
        partial={listing === 'partial'}
        start={start}
        showAll={() => scope.setScope(true)}
      />
    </section>
  )
}
