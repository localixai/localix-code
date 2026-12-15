/**
 * Where the person stands, as the head's one line, from the top of the hierarchy down: the server
 * (the localixd in use) while the account has more than one, the project on it, the chat in it.
 * Each step is a switch to its siblings, a menu of them, so going to another server, project or
 * chat is one click and a few letters; the last step is where they are, bright. A step the person
 * is not under yet (no project on the connections' page) is left out; the place given (`place`)
 * stands last instead. A line wider than its place scrolls sideways, never wraps or cuts
 * (`.lx-across`): an edge with more past it fades, the last step is kept in sight, and a step's
 * menu stands outside the row so it is never clipped. In the phone's drawer the same steps are its
 * large rows (`crumbs-face.ts`): the machine always, then the project with its folder under its
 * name.
 */
import { chatName } from './window-title.ts'
import { NEW_WORK_SESSION } from './keys.ts'
import type { ProjectRow, SessionRow } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import type { ListEntry } from '../controls/option-list.tsx'
import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { inFolders } from '../lib/paths.ts'
import { useEdges } from '../lib/use-edges.ts'
import { useCrumbRows } from './crumbs-face.ts'
import { chatOf } from './route.ts'
import type { PageStore } from '../page/store.ts'
import { usePageSnapshot } from './snapshot.ts'
import { usePlaces } from '../slots.tsx'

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
  /** Leads to the machines screen outside a workspace (inside one it is the workspace's tab); none
   *  where the host has no way to it. */
  readonly manageServers?: () => void
  /** Adds a machine to the account ("Add Machine…"); none where the host cannot. */
  readonly addServer?: () => void
  /** Opens the machine in use's own sheet ("Manage Machine…": a phone's own server, its state,
   *  stop, remove, keys); none where the host has none. */
  readonly manageServer?: () => void
  /** The project open and its chats, when the workspace is shown. */
  readonly work: CrumbWork | null
  /** Where the person is when it is no project: "Connections". */
  readonly place?: string
}

export interface CrumbWork {
  readonly store: PageStore
  readonly folder: string
  readonly openProject: (path: string) => void
  /** Opens a folder of the machine as a project ("Open Folder…", as the app's menu has it). */
  readonly openFolder?: () => void
  readonly closeProject?: () => void
}

/** Rows of a chat menu, newest first, and how many the menu shows before its filter. */
const CHATS = 40
const MANAGE = '\u0000manage'
const ADD = '\u0000add'
const MANAGE_ONE = '\u0000manage-one'
const NEW_CHAT = '\u0000new'
const CLOSE_PROJECT = '\u0000close'
const OPEN_FOLDER = '\u0000open'
/** The project step's name while no project is open. */
const NO_PROJECT = 'No Project'

/** Whether the machine is named at all: only once there are two to tell apart. */
export const machineShown = (servers: readonly unknown[]): boolean => servers.length > 1

const baseName = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path

function Slash() {
  return (
    <span aria-hidden="true" className="lx-bar-step-sep">
      /
    </span>
  )
}

/** One step: its name and a chevron, a menu of the step's siblings; the same in the drawer. */
function Step(props: {
  readonly label: string
  readonly entries: readonly ListEntry[]
  readonly pick: (id: string) => void
  readonly last: boolean
  readonly lead?: ReactNode
  readonly title?: string | undefined
  readonly filter?: string
  /** In the drawer: the large row's mark and the line under its name. */
  readonly row?: { readonly mark: ReactNode; readonly detail: string }
}) {
  const rows = useCrumbRows()
  return (
    <Menu
      label={props.label}
      align="start"
      side="bottom"
      fixed
      entries={props.entries}
      pick={(entry) => props.pick(entry.id)}
      {...(props.filter === undefined ? {} : { filter: props.filter })}
      trigger={(trigger) =>
        rows && props.row ? (
          <button {...trigger} type="button" title={props.title} className="lx-nav-place">
            <span className="lx-nav-place-mark">{props.row.mark}</span>
            <span className="lx-nav-place-name">{props.label}</span>
            <span className="lx-nav-place-detail">{props.row.detail}</span>
          </button>
        ) : (
          <button
            {...trigger}
            type="button"
            title={props.title}
            className="lx-bar-step"
            data-here={props.last || undefined}
          >
            {props.lead}
            <span className="lx-bar-step-name">{props.label}</span>
            <Icon name="chevron-down" size={9} />
          </button>
        )
      }
    />
  )
}

function ServerStep(props: CrumbsProps & { readonly last: boolean }) {
  const current = props.servers.find((each) => each.id === props.server)
  // Inside a workspace the machines screen is its tab; elsewhere the host's own way to it.
  const places = usePlaces()
  const machines = places ? () => places.page('machines') : props.manageServers
  const entries: ListEntry[] = [
    ...props.servers.map((each) => ({
      id: each.id,
      label: each.name,
      detail: each.detail,
      checked: each.id === props.server,
    })),
    ...(props.manageServer
      ? [{ id: MANAGE_ONE, label: 'Manage Machine…', lead: <Icon name="gear" />, group: '' }]
      : []),
    ...(props.addServer
      ? [{ id: ADD, label: 'Add Machine…', lead: <Icon name="plus" />, group: '' }]
      : []),
    ...(machines
      ? [{ id: MANAGE, label: 'Machines…', lead: <Icon name="computer" />, group: '' }]
      : []),
  ]
  return (
    <Step
      label={current?.name ?? 'No Machine'}
      title={current === undefined ? undefined : `${current.name} on ${current.detail}`}
      row={{
        mark: <Icon name="server" size={22} />,
        detail: current === undefined ? 'Add a machine to work on' : 'Machine',
      }}
      entries={entries}
      pick={(id) => {
        if (id === MANAGE) machines?.()
        else if (id === MANAGE_ONE) props.manageServer?.()
        else if (id === ADD) props.addServer?.()
        else if (id !== props.server) props.pickServer(id)
      }}
      last={props.last}
    />
  )
}

function ProjectStep(props: {
  readonly folder: string
  readonly projects: readonly ProjectRow[]
  readonly open: (path: string) => void
  readonly openFolder: (() => void) | undefined
  readonly closeProject: (() => void) | undefined
  /** Add Machine…, here while the machine has no step of its own. */
  readonly addServer: (() => void) | undefined
}) {
  const { folder, projects, openFolder } = props
  // No project open (a browser, which cannot know the computer's home): the step says so, and
  // its menu is the machine's projects to open.
  const none = folder === ''
  const known = none || projects.some((project) => project.path === folder)
  const rows = known ? projects : [{ path: folder, name: baseName(folder) }, ...projects]
  // As the app's project menu: Open Folder… first, then the projects, each its folder.
  const entries: ListEntry[] = [
    ...(openFolder
      ? [{ id: OPEN_FOLDER, label: 'Open Folder…', lead: <Icon name="folder-plus" /> }]
      : []),
    ...rows.map((project, index) => ({
      id: project.path,
      label: project.name,
      ...(rows.some((other) => other.name === project.name && other.path !== project.path)
        ? { detail: project.path }
        : {}),
      lead: <Icon name="folder" />,
      checked: project.path === folder,
      divided: !!openFolder && index === 0,
    })),
    ...(props.closeProject && !none
      ? [{ id: CLOSE_PROJECT, label: 'Close Project', divided: true }]
      : []),
    ...(props.addServer
      ? [{ id: ADD, label: 'Add Machine…', lead: <Icon name="plus" />, divided: true }]
      : []),
  ]
  return (
    <Step
      label={none ? NO_PROJECT : baseName(folder)}
      title={none ? NO_PROJECT : folder}
      lead={<Icon name="folder" size={13} />}
      row={{ mark: <Icon name="folder" size={22} />, detail: none ? 'Open a project' : folder }}
      entries={entries}
      pick={(path) => {
        if (path === OPEN_FOLDER) openFolder?.()
        else if (path === CLOSE_PROJECT) props.closeProject?.()
        else if (path === ADD) props.addServer?.()
        else if (path !== folder) props.open(path)
      }}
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
  const entries: ListEntry[] = [
    // A new chat not yet sent is no row of its own: the menu's first row makes another.
    { id: NEW_CHAT, label: NEW_WORK_SESSION, lead: <Icon name="plus" /> },
    ...mine.slice(0, CHATS).map((row) => ({
      id: row.id,
      label: row.title || 'Untitled chat',
      checked: row.id === chosen,
      group: 'Chats',
    })),
  ]
  return (
    <Step
      lead={<Icon name="terminal" size={13} />}
      label={chatName({ sessions: props.sessions, chosen }, folder)}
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

function WorkSteps(props: {
  readonly work: CrumbWork
  readonly addServer: (() => void) | undefined
}) {
  const { store, folder, openProject, openFolder } = props.work
  const { view, route } = usePageSnapshot(store)
  // The drawer's rows are the machine and the project: the chat is the screen itself.
  const rows = useCrumbRows()
  return (
    <>
      <ProjectStep
        closeProject={props.work.closeProject}
        folder={folder}
        projects={view.projects}
        open={openProject}
        openFolder={openFolder}
        addServer={props.addServer}
      />
      {rows || folder === '' ? null : (
        <>
          <Slash />
          <ChatStep store={store} folder={folder} sessions={view.sessions} chosen={chatOf(route)} />
        </>
      )}
    </>
  )
}

/** The crumbs at the phone drawer's top: the machine always, then the project, each a large row
 *  of its mark, its name and under it what it is, opening its menu as a sheet; the chat is the
 *  screen itself. */
function CrumbRows(props: CrumbsProps) {
  return (
    <nav aria-label="Where you are" className="lx-nav-rows">
      <ServerStep {...props} last={props.work === null} />
      {props.work === null ? null : <WorkSteps work={props.work} addServer={undefined} />}
    </nav>
  )
}

/** The crumbs as the head's one line, scrolling sideways where it is wider than its place. */
function CrumbLine(props: CrumbsProps) {
  const row = useRef<HTMLElement>(null)
  const edges = useEdges(row)
  // The machine the window is on is always named first, even the only one: its menu is where
  // the account's machines are switched and added (TERM-122).
  const named = props.servers.length > 0 || props.work === null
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
      {named ? (
        <ServerStep {...props} last={props.work === null && props.place === undefined} />
      ) : null}
      {named && props.work ? <Slash /> : null}
      {props.work === null ? null : (
        <WorkSteps work={props.work} addServer={named ? undefined : props.addServer} />
      )}
      {props.place === undefined ? null : (
        <>
          <Slash />
          <span className="truncate px-1.5 text-sm text-foreground">{props.place}</span>
        </>
      )}
    </nav>
  )
}

export function Crumbs(props: CrumbsProps) {
  return useCrumbRows() ? <CrumbRows {...props} /> : <CrumbLine {...props} />
}
