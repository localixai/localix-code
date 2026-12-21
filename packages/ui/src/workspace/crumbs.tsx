/**
 * Where the person stands, as the head's one line, from the top of the hierarchy down: the server
 * (the localixd in use) while the account has more than one, the project on it, the chat in it.
 * Each step is a switch to its siblings, a menu of them, so going to another server, project or
 * chat is one click and a few letters; the last step is where they are, bright. A step the person
 * is not under yet (no project on the connections' page) is left out; the place given (`place`)
 * stands last instead. A line narrower than its steps scrolls sideways without squeezing names:
 * the newest active step scrolls into view on change, an edge with more past it fades, and a
 * step's menu stands outside the row so it is never clipped. In the phone's drawer they are one
 * switch instead (`place-rows.tsx`): the project over its machine, one sheet of both. Both faces
 * build their menus from `place-entries.tsx`.
 */
import { chatName } from './window-title.ts'
import { NEW_WORK_SESSION } from './keys.ts'
import type { HarnessView, SessionRow } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { inFolders } from '../lib/paths.ts'
import { useEdges } from '../lib/use-edges.ts'
import { useCrumbRows } from './crumbs-face.ts'
import { chatOf } from './route.ts'
import type { CrumbsProps, CrumbWork } from './crumbs-props.ts'
import type { PageStore } from '../page/store.ts'
import { usePageSelector } from './snapshot.ts'
import { usePlaces } from '../slots.tsx'
import type { ProjectMenu } from './place-entries.tsx'
import {
  baseName,
  machineEntries,
  pickMachine,
  pickProject,
  projectEntries,
} from './place-entries.tsx'
import { PlaceRows } from './place-rows.tsx'
import { WhereSheet } from './where-sheet.tsx'

export type { CrumbServer, CrumbsProps, CrumbWork } from './crumbs-props.ts'

/** Rows of a chat menu, newest first, and how many the menu shows before its filter. */
const CHATS = 40
const NEW_CHAT = '\u0000new'
/** The project step's name while no project is open. */
const NO_PROJECT = 'No Project'

function Slash() {
  return (
    <span aria-hidden="true" className="lx-bar-step-sep">
      /
    </span>
  )
}

/** A computer's detail only when it adds information beyond the computer's own name. */
function distinctDetail(name: string, detail: string): string | undefined {
  const trimmed = detail.trim()
  if (trimmed === '' || trimmed.toLowerCase() === name.trim().toLowerCase()) return undefined
  return trimmed
}

/** Computer menu entries with redundant details suppressed and consistent leading icons. */
function serverMenuEntries(props: CrumbsProps, machines: (() => void) | undefined): ListEntry[] {
  const byId = new Map(props.servers.map((each) => [each.id, each]))
  return machineEntries(props, machines).map((entry, index) => {
    const server = byId.get(entry.id)
    if (server === undefined) {
      return props.servers.length > 0 && index === props.servers.length
        ? { ...entry, divided: true }
        : entry
    }
    const detail = distinctDetail(server.name, server.detail)
    return {
      id: entry.id,
      label: entry.label,
      lead: entry.lead ?? <Icon name="computer" />,
      ...(entry.checked === undefined ? {} : { checked: entry.checked }),
      ...(entry.group === undefined ? {} : { group: entry.group }),
      ...(detail === undefined ? {} : { detail }),
    }
  })
}

/** One step: its name and a chevron, a menu of the step's siblings. */
function Step(props: {
  readonly label: string
  readonly menuLabel?: string
  readonly entries: readonly ListEntry[]
  readonly pick: (id: string) => void
  readonly last: boolean
  readonly lead?: ReactNode
  readonly title?: string | undefined
  readonly filter?: string
}) {
  return (
    <Menu
      label={props.menuLabel ?? props.label}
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
          className="lx-bar-step"
          data-here={props.last || undefined}
        >
          {props.lead}
          <span className="lx-bar-step-name">{props.label}</span>
          <Icon name="chevron-down" size={9} />
        </button>
      )}
    />
  )
}

function ServerStep(props: CrumbsProps & { readonly last: boolean }) {
  const current = props.servers.find((each) => each.id === props.server)
  // Inside a workspace the machines screen is its tab; elsewhere the host's own way to it.
  const places = usePlaces()
  const machines = places ? () => places.page('machines') : props.manageServers
  const currentDetail =
    current === undefined ? undefined : distinctDetail(current.name, current.detail)
  const title =
    current === undefined
      ? undefined
      : currentDetail === undefined
        ? current.name
        : `${current.name} on ${currentDetail}`
  return (
    <Step
      label={current?.name ?? 'No Computer'}
      menuLabel="Computers"
      title={title}
      entries={serverMenuEntries(props, machines)}
      pick={(id) => pickMachine(props, machines, id)}
      last={props.last}
    />
  )
}

/** The project step: its menu is the machine's projects; no project open (a browser, which
 *  cannot know the computer's home) says so. */
function ProjectStep(props: ProjectMenu) {
  const none = props.folder === ''
  return (
    <Step
      label={none ? NO_PROJECT : baseName(props.folder)}
      menuLabel="Projects"
      title={none ? NO_PROJECT : props.folder}
      lead={<Icon name="folder" size={13} />}
      entries={projectEntries(props)}
      pick={(path) => pickProject(props, path)}
      last={false}
      filter="Find a project"
    />
  )
}

/** A session's leading glyph: its agent's mark once started, else the neutral session glyph. */
function sessionLead(row: SessionRow | undefined, harnesses: readonly HarnessView[]): ReactNode {
  if (row?.harness === undefined || row.harness === null) return <Icon name="chat" size={13} />
  const svg = harnesses.find((each) => each.id === row.harness?.id)?.icon ?? null
  return <HarnessIcon svg={svg} name={row.harness.name} size={13} />
}

function ChatStep(props: {
  readonly store: PageStore
  readonly folder: string
  readonly sessions: readonly SessionRow[]
  readonly harnesses: readonly HarnessView[]
  readonly chosen: string | null
}) {
  const { store, folder, harnesses, chosen } = props
  const mine = props.sessions
    .filter((row) => inFolders(row.cwd, [folder]))
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
  const current = chosen === null ? undefined : mine.find((row) => row.id === chosen)
  const entries: ListEntry[] = [
    // A new session not yet started with an agent stands first and is checked while active.
    { id: NEW_CHAT, label: NEW_WORK_SESSION, lead: <Icon name="plus" />, checked: chosen === null },
    ...mine.slice(0, CHATS).map((row) => ({
      id: row.id,
      label: row.title.trim() || 'Untitled session',
      lead: sessionLead(row, harnesses),
      checked: row.id === chosen,
      group: 'Sessions',
    })),
  ]
  return (
    <Step
      lead={sessionLead(current, harnesses)}
      label={chatName({ sessions: props.sessions, chosen }, folder)}
      menuLabel="Sessions"
      entries={entries}
      pick={(id) =>
        store.host.navigate(
          id === NEW_CHAT ? { kind: 'home' } : { kind: 'session', session: id as SessionRow['id'] },
        )
      }
      last
      filter="Find a session"
    />
  )
}

function WorkSteps(props: {
  readonly work: CrumbWork
  readonly addServer: (() => void) | undefined
}) {
  const { store, folder, openProject, openFolder } = props.work
  // What the steps name: the crumbs over a chat, and the drawer's head, stay as they are while it
  // streams.
  const { projects, sessions, harnesses, chosen } = usePageSelector(store, (snap) => ({
    projects: snap.view.projects,
    sessions: snap.view.sessions,
    harnesses: snap.view.connection.harnesses,
    chosen: chatOf(snap.route),
  }))
  return (
    <>
      <ProjectStep
        closeProject={props.work.closeProject}
        folder={folder}
        projects={projects}
        open={openProject}
        openFolder={openFolder}
        addServer={props.addServer}
      />
      {folder === '' ? null : (
        <>
          <Slash />
          <ChatStep
            store={store}
            folder={folder}
            sessions={sessions}
            harnesses={harnesses}
            chosen={chosen}
          />
        </>
      )}
    </>
  )
}

/** The crumbs as the head's one line: scrolls sideways when narrower than its steps so no step
 *  collapses to a stub, keeping the current trailing step in view whenever navigation changes. */
function CrumbLine(props: CrumbsProps) {
  const row = useRef<HTMLElement>(null)
  const edges = useEdges(row)
  // The machine the window is on is always named first, even the only one: its menu is where
  // the account's machines are switched and added (TERM-122).
  const named = props.servers.length > 0 || props.work === null
  const folder = props.work?.folder ?? ''
  useEffect(() => {
    const node = row.current
    if (!node) return undefined
    const frame = requestAnimationFrame(() => {
      if (node.scrollWidth > node.clientWidth) node.scrollLeft = node.scrollWidth
    })
    return () => cancelAnimationFrame(frame)
  }, [props.server, folder, props.place])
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

/** The crumbs in their face for the window, with the sheet of where the person works beside
 *  them, which their switch and the project's pill over the composer open (`where-sheet.tsx`). */
export function Crumbs(props: CrumbsProps) {
  return (
    <>
      {useCrumbRows() ? <PlaceRows {...props} /> : <CrumbLine {...props} />}
      <WhereSheet {...props} />
    </>
  )
}
