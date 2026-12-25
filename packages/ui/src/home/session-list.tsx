/**
 * The session list: a search field (or the host's, given as `query`), which folders it shows (by default only chats whose folder
 * lies in the workspace, with a quiet switch to every folder, remembered by the page), then the
 * chats grouped by day, newest first. With a daemon that knows a thousand chats, only the first
 * ones are drawn and "Show more" draws the next; search narrows the shown set. An empty workspace
 * offers to start its first chat.
 */
import type { HarnessView, Listing, SessionRow as Row } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useMemo, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { usePageFlag } from '../flags.tsx'
import { Icon } from '../icons/icon.tsx'
import { inFolders, matchesQuery } from '../lib/paths.ts'
import { groupByDay } from '../lib/time.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useClock } from '../motion/use-clock.ts'
import type { DraftChat } from './session-draft.tsx'
import { DraftRow } from './session-draft.tsx'
import { SessionGroups } from './session-groups.tsx'
import type { SessionManage } from './session-manage.tsx'
import type { WorkSessions } from './session-work.tsx'
import { WorkBand } from './session-work.tsx'
import { SearchField } from '../controls/fields.tsx'
import { NEW_WORK_SESSION } from '../workspace/keys.ts'
import { MachineWait } from './machine-wait.tsx'

/** The page preference that shows chats of every folder. */
const ALL_FOLDERS = 'sessions.all-folders'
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
  /**
   * Held to `folders`, with no switch to every folder: a host whose side stands under one project
   * (the web's workspace), where another project is opened from the project's menu.
   */
  readonly held?: boolean
  /** Rename and delete from each row; absent, rows only open their chats. */
  readonly manage?: SessionManage | undefined
  /** The list's own search field, for a key that puts the keyboard in it. */
  readonly searchRef?: RefObject<HTMLInputElement | null> | undefined
  /** Drawn as a workspace's side draws its sessions (`session-work.tsx`). */
  readonly work?: WorkSessions | undefined
  /** The chat shown while it is new, at the head of a project's list (`session-draft.tsx`). */
  readonly draft?: DraftChat | null | undefined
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
      <p className="lx-quiet">No sessions in this workspace yet.</p>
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

/** Whose list it is: a workspace side's work sessions, a phone drawer's chats (held to its
 *  project), every folder's chats, or this workspace's alone. */
type Whose = 'work' | 'held' | 'all' | 'workspace'

/** The one quiet line of an empty list: a project's says the product's words, title case (a phone
 *  drawer's tab is its Chats, a workspace side's its work sessions); the chats' history its own. */
const PROJECT = { none: 'No Sessions', missed: () => 'No Matching Sessions' }
const HISTORY = {
  none: 'No sessions yet.',
  missed: (query: string) => `No sessions match “${query}”.`,
}
const EMPTY_WORDS = { work: PROJECT, held: PROJECT, all: HISTORY, workspace: HISTORY } as const

interface NotesProps {
  /** The query that found nothing, or empty. */
  readonly query: string
  readonly empty: boolean
  readonly partial: boolean
  readonly start: (() => void) | null
  readonly showAll: () => void
  readonly whose: Whose
}

/** What the list says under its rows: nothing found, nothing yet, more on its way. */
function ListNotes({ query, empty, partial, start, showAll, whose }: NotesProps) {
  const words = EMPTY_WORDS[whose]
  return (
    <>
      {query ? (
        <p className="lx-quiet lx-list-note" data-empty="">
          {words.missed(query)}
        </p>
      ) : null}
      {!empty ? null : whose === 'workspace' ? (
        <EmptyWorkspace start={start} showAll={showAll} />
      ) : whose === 'work' ? (
        <p className="lx-quiet lx-list-note lx-work-empty">{words.none}</p>
      ) : (
        <p className="lx-quiet lx-list-note" data-empty="">
          {words.none}
        </p>
      )}
      {partial ? (
        <p className="lx-quiet lx-list-note">
          <ShimmerText>Loading more sessions</ShimmerText>
        </p>
      ) : null}
    </>
  )
}

/** The rows a scope shows, and how many the workspace scope leaves out. */
function useScoped(rows: readonly Row[], folders: readonly string[], held: boolean) {
  const flag = usePageFlag(ALL_FOLDERS)
  const scoped = folders.length > 0
  const all = !scoped || (flag.on && !held)
  const inside = useMemo(
    () => (scoped ? rows.filter((row) => inFolders(row.cwd, folders)) : rows),
    [rows, folders, scoped],
  )
  return {
    all,
    scoped,
    shown: all ? rows : inside,
    hidden: rows.length - inside.length,
    setScope: flag.set,
  }
}

/** The search: the host's when it gives one, else the list's own, with its own field. */
function useQuery(given: string | undefined) {
  const [own, setQuery] = useState('')
  return { query: given ?? own, setQuery, ownField: given === undefined }
}

/** The switch to every folder: only where the list is scoped and not held to its project. */
const showsScope = (scoped: boolean, count: number, held: boolean | undefined): boolean =>
  scoped && count > 0 && held !== true

const whoseList = (work: boolean, held: boolean | undefined, all: boolean): Whose =>
  work ? 'work' : held === true ? 'held' : all ? 'all' : 'workspace'

/** The rows' groups by day, under their quiet headings, in a workspace's side as anywhere. */
const groupsOf = (rows: readonly Row[], now: number) => groupByDay(rows, (row) => row.orderAt, now)

/** The list's head: a workspace side's band, else its own search once it has chats. */
function ListHead(props: {
  readonly work: WorkSessions | undefined
  readonly search: boolean
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly field: RefObject<HTMLInputElement | null> | undefined
}) {
  const { work, query, setQuery, field } = props
  if (work) {
    const add = <IconButton icon="plus" label={NEW_WORK_SESSION} onClick={work.add} />
    return <WorkBand {...{ query, setQuery, field, add }} label="Search sessions" />
  }
  if (!props.search) return null
  return <SearchField query={query} set={setQuery} label="Search sessions" field={field} />
}

/** The new chat at the list's head, unless a search narrows the list. */
const draftShown = (query: string, draft: DraftChat | null | undefined): DraftChat | null =>
  query ? null : (draft ?? null)

/** Whether the list says its empty line: nothing found with no search, the list read, and no new
 *  chat at its head. */
const isEmpty = (query: string, found: number, listing: Listing, draft: DraftChat | null) =>
  !query && found === 0 && listing !== 'loading' && draft === null

export function SessionList(props: SessionListProps) {
  const { rows, listing, harnesses, folders, open, start } = props
  const { query, setQuery, ownField } = useQuery(props.query)
  const [limit, setLimit] = useState(PAGE)
  const now = useClock(false)
  const scope = useScoped(rows, folders, props.held === true)
  const found = useMemo(
    () =>
      scope.shown.filter((row) => matchesQuery(query, row.title, row.cwd, row.harness?.name ?? '')),
    [scope.shown, query],
  )
  const work = props.work
  const groups = useMemo(() => groupsOf(found.slice(0, limit), now), [found, limit, now])
  const loading = listing === 'loading' && rows.length === 0
  const draft = draftShown(query, props.draft)
  const showFolder = scope.all || folders.length > 1
  const shared = {
    harnesses,
    now,
    open,
    showFolder,
    manage: props.manage,
    work,
  }
  return (
    <section className="lx-sessions" aria-label="Sessions" data-look={work ? 'work' : undefined}>
      <ListHead
        work={work}
        search={ownField && scope.shown.length > 0}
        query={query}
        setQuery={setQuery}
        field={props.searchRef}
      />
      {showsScope(scope.scoped, rows.length, props.held) ? (
        <Scope all={scope.all} hidden={scope.hidden} toggle={() => scope.setScope(!scope.all)} />
      ) : null}
      {draft ? <DraftRow draft={draft} /> : null}
      {
        // Under the new chat's row, where the chats come: the row keeps its place as they do. In
        // a workspace a row is one line, so its placeholders are one bar each.
        loading ? (
          <MachineWait>
            <SkeletonRows count={6} lines={work ? 1 : 2} />
          </MachineWait>
        ) : null
      }
      <SessionGroups {...shared} groups={groups} />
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
        empty={isEmpty(query, found.length, listing, draft)}
        partial={listing === 'partial'}
        start={start}
        showAll={() => scope.setScope(true)}
        whose={whoseList(work !== undefined, props.held, scope.all)}
      />
    </section>
  )
}
