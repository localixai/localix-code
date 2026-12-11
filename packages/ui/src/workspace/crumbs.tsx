/**
 * Where the person stands, as the head's one line, from the top of the hierarchy down: the server
 * (the localixd in use), the project on it, the chat in it. Each step is a switch to its siblings,
 * a menu of them, so going to another server, project or chat is one click and a few letters;
 * the last step is where they are, bright. A step the person is not under yet (no project on the
 * connections' page) is left out; the place given (`place`) stands last instead. A line wider than
 * its place scrolls sideways, never wraps or cuts (`.lx-across`): an edge with more past it fades,
 * the last step is kept in sight, and a step's menu stands outside the row so it is never clipped.
 */
import type { ProjectRow, SessionRow } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import type { ListEntry } from '../controls/option-list.tsx'
import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { cn } from '../kit/cn.ts'
import { FOCUS, ROW } from '../kit/classes.ts'
import { inFolders } from '../lib/paths.ts'
import { useEdges } from '../lib/use-edges.ts'
import { chatOf } from './route.ts'
import type { PageStore } from '../page/store.ts'
import { usePageSnapshot } from './snapshot.ts'

/** A server the page can reach. */
export interface CrumbServer {
  readonly id: string
  readonly name: string
  /** Where it is: its address. */
  readonly detail: string
}

export interface CrumbsProps {
  readonly servers: readonly CrumbServer[]
  /** The server in use, by its id. */
  readonly server: string | null
  readonly pickServer: (id: string) => void
  /** Leads to the servers' page, to add or forget one. */
  readonly manageServers: () => void
  /** The project open and its chats, when the workspace is shown. */
  readonly work: CrumbWork | null
  /** Where the person is when it is no project: "Connections". */
  readonly place?: string
}

export interface CrumbWork {
  readonly store: PageStore
  readonly folder: string
  readonly openProject: (path: string) => void
}

/** Rows of a chat menu, newest first, and how many the menu shows before its filter. */
const CHATS = 40
const MANAGE = '\u0000manage'
const NEW_CHAT = '\u0000new'

const baseName = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path

function Slash() {
  return (
    <span aria-hidden="true" className="px-0.5 text-muted-foreground/50">
      /
    </span>
  )
}

/** One step: its name and a chevron, a menu of the step's siblings. */
function Step(props: {
  readonly label: string
  readonly entries: readonly ListEntry[]
  readonly pick: (id: string) => void
  readonly last: boolean
  readonly lead?: ReactNode
  readonly title?: string | undefined
  readonly filter?: string
}) {
  return (
    <Menu
      label={props.label}
      align="start"
      side="bottom"
      fixed
      entries={props.entries}
      pick={(entry) => props.pick(entry.id)}
      {...(props.filter === undefined ? {} : { filter: props.filter })}
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          title={props.title}
          className={cn(
            ROW.base,
            ROW.hover,
            FOCUS,
            'flex h-7 items-center gap-1 px-1.5 text-sm',
            props.last ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {props.lead}
          <span className="max-w-[20rem] truncate">{props.label}</span>
          <Icon name="chevron-down" size={12} className="shrink-0 opacity-60" />
        </button>
      )}
    />
  )
}

function ServerStep(props: CrumbsProps & { readonly last: boolean }) {
  const current = props.servers.find((each) => each.id === props.server)
  const entries: ListEntry[] = [
    ...props.servers.map((each) => ({
      id: each.id,
      label: each.name,
      detail: each.detail,
      checked: each.id === props.server,
    })),
    { id: MANAGE, label: 'Connections', lead: <Icon name="server" />, group: '' },
  ]
  return (
    <Step
      label={current?.name ?? 'No server'}
      title={current === undefined ? undefined : `${current.name} on ${current.detail}`}
      entries={entries}
      pick={(id) => (id === MANAGE ? props.manageServers() : props.pickServer(id))}
      last={props.last}
    />
  )
}

function ProjectStep(props: {
  readonly folder: string
  readonly projects: readonly ProjectRow[]
  readonly open: (path: string) => void
}) {
  const { folder, projects } = props
  const known = projects.some((project) => project.path === folder)
  const rows = known ? projects : [{ path: folder, name: baseName(folder) }, ...projects]
  return (
    <Step
      label={baseName(folder)}
      title={folder}
      entries={rows.map((project) => ({
        id: project.path,
        label: project.name,
        detail: project.path,
        checked: project.path === folder,
      }))}
      pick={(path) => (path === folder ? undefined : props.open(path))}
      last={false}
      filter="Find a project"
    />
  )
}

function ChatStep(props: {
  readonly store: PageStore
  readonly folder: string
  readonly sessions: readonly SessionRow[]
  readonly chosen: string | null
}) {
  const { store, folder, chosen } = props
  const mine = props.sessions
    .filter((row) => inFolders(row.cwd, [folder]))
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
  const current = mine.find((row) => row.id === chosen) ?? null
  const entries: ListEntry[] = [
    { id: NEW_CHAT, label: 'New chat', lead: <Icon name="plus" />, checked: chosen === null },
    ...mine.slice(0, CHATS).map((row) => ({
      id: row.id,
      label: row.title || 'Untitled chat',
      checked: row.id === chosen,
      group: 'Chats',
    })),
  ]
  return (
    <Step
      label={current === null ? 'New chat' : current.title || 'Untitled chat'}
      entries={entries}
      pick={(id) =>
        store.host.navigate(
          id === NEW_CHAT ? { kind: 'home' } : { kind: 'session', session: id as SessionRow['id'] },
        )
      }
      last
      filter="Find a chat"
    />
  )
}

function WorkSteps(props: { readonly work: CrumbWork }) {
  const { store, folder, openProject } = props.work
  const { view, route } = usePageSnapshot(store)
  return (
    <>
      <Slash />
      <ProjectStep folder={folder} projects={view.projects} open={openProject} />
      <Slash />
      <ChatStep store={store} folder={folder} sessions={view.sessions} chosen={chatOf(route)} />
    </>
  )
}

export function Crumbs(props: CrumbsProps) {
  const row = useRef<HTMLElement>(null)
  const edges = useEdges(row)
  const where = `${props.server ?? ''}|${props.work?.folder ?? ''}|${props.place ?? ''}`
  useEffect(() => {
    const node = row.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [where])
  return (
    <nav
      ref={row}
      aria-label="Where you are"
      className="lx-across min-w-0 flex-1 gap-0.5"
      data-fade-start={edges.start || undefined}
      data-fade-end={edges.end || undefined}
    >
      <ServerStep {...props} last={props.work === null && props.place === undefined} />
      {props.work === null ? null : <WorkSteps work={props.work} />}
      {props.place === undefined ? null : (
        <>
          <Slash />
          <span className="truncate px-1.5 text-sm text-foreground">{props.place}</span>
        </>
      )}
    </nav>
  )
}
