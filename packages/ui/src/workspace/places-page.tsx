/**
 * A machine's projects, the phone drawer's page of where the person works (`places-over.ts`):
 * the top line names the machine in use with its state under it and leads to that machine's own
 * page; its ‹ returns to the drawer; Computer switches or manages computers (`machines-over.tsx`);
 * its + opens a folder of the machine as a project. Under it only projects, each its name over its
 * folder, the open one checked. A project's row slides out Pin and Remove (`SwipeRow`; a long
 * press too): Remove takes it off the list and leaves its folder where it is.
 */
import type { ProjectRow, ViewState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { SwipeRow } from '../controls/swipe-row.tsx'
import { homePath } from '../lib/paths.ts'
import { IN_USE, REACHED, rowLine } from '../machines/machine-rows.ts'
import type { MachineRow } from '../machines/machine-rows.ts'
import { showToast } from '../toast/store.ts'
import { useCloseDrawer } from './crumbs-face.ts'
import type { CrumbsProps, CrumbWork } from './crumbs-props.ts'
import { MachinesOver, useMachineDetails, useMachineRows } from './machines-over.tsx'
import { afterBack } from './phone-back.ts'
import type { PlaceProject } from './place-entries.tsx'
import { projectRows } from './place-entries.tsx'
import type { PlacesAt } from './places-over.ts'
import { putPlacesOver, showPlaces, usePlacesAt } from './places-over.ts'
import {
  escapeBack,
  PlaceRow,
  PlacesFind,
  PlacesGroup,
  PlacesHead,
  PlacesMore,
  placesFound,
} from './places-parts.tsx'
import { usePageSnapshot } from './snapshot.ts'

/** From this many projects the page has its field. */
const FIELD_FROM = 7

const leave = () => putPlacesOver(false)

/** The open one first, then the machine's own order: the pinned, then the last opened. */
function openFirst(folder: string, rows: readonly PlaceProject[]): readonly PlaceProject[] {
  const open = rows.find((row) => row.path === folder)
  return open === undefined ? rows : [open, ...rows.filter((row) => row !== open)]
}

/** A project's row, with Pin (or Unpin) and, for one not open, Remove from the list. */
function ProjectRowOf(props: {
  readonly work: CrumbWork
  readonly row: PlaceProject
  readonly kept: ProjectRow | undefined
}) {
  const { work, row, kept } = props
  const closeDrawer = useCloseDrawer()
  const open = row.path === work.folder
  const pinned = kept?.pinned === true
  const post = work.store.host.post
  const acts = [
    {
      label: pinned ? 'Unpin' : 'Pin',
      icon: pinned ? ('pinned' as const) : ('pin' as const),
      run: () => post({ type: 'project.pin', path: row.path, pinned: !pinned }),
    },
    ...(open
      ? []
      : [
          {
            label: 'Remove from Projects',
            icon: 'trash' as const,
            danger: true,
            run: () => {
              post({ type: 'project.forget', path: row.path })
              showToast(`${row.name} removed from Projects; its folder stays`)
            },
          },
        ]),
  ]
  return (
    <SwipeRow label={row.name} acts={acts}>
      <PlaceRow
        label={row.name}
        detail={homePath(row.path)}
        current={open}
        run={() => {
          leave()
          if (open) return
          closeDrawer?.()
          afterBack(() => work.openProject(row.path))
        }}
      />
    </SwipeRow>
  )
}

/** The machine's projects, the open one first and checked. */
function Projects(props: {
  readonly work: CrumbWork
  readonly projects: readonly ProjectRow[]
  readonly query: string
}) {
  const { work, projects, query } = props
  const all = openFirst(work.folder, projectRows(work.folder, projects))
  const found = placesFound(all, query, (row) => `${row.name} ${row.path}`)
  // A project opened from elsewhere on the page (Open Folder…) is where the person goes.
  const first = useRef(work.folder)
  useEffect(() => {
    if (work.folder !== first.current) leave()
  }, [work.folder])
  if (found.total === 0)
    return <p className="lx-places-none">{query ? 'No project matches.' : 'No projects yet.'}</p>
  return (
    <>
      {found.rows.map((row) => (
        <ProjectRowOf
          key={row.path}
          work={work}
          row={row}
          kept={projects.find((each) => each.path === row.path)}
        />
      ))}
      <PlacesMore shown={found.rows.length} total={found.total} />
    </>
  )
}

/** A short summary of the other computers available to switch to. */
function switchDetail(rows: readonly MachineRow[], current: MachineRow | undefined): string {
  const others = rows.filter((row) => row.id !== current?.id)
  const ready = others.filter((row) => REACHED[row.status])
  if (ready.length === 1 && ready[0]) return `${ready[0].name} online`
  if (ready.length > 1) return `${ready.length} online`
  return `${rows.length} computers`
}

/** The Computer section over Projects: switch to another computer or manage the current one. */
function ComputerSection(props: {
  readonly rows: readonly MachineRow[]
  readonly machine: MachineRow | undefined
  readonly canList: boolean
  readonly onManage: (row: MachineRow) => void
}) {
  const { rows, machine, canList, onManage } = props
  if (!canList && !machine) return null
  const multiple = rows.length > 1
  return (
    <PlacesGroup name="Computer">
      {canList ? (
        <PlaceRow
          label={multiple ? 'Switch Computer' : 'Computers'}
          value={multiple ? switchDetail(rows, machine) : undefined}
          detail={multiple ? undefined : 'Switch or add another computer'}
          trailing="chevron"
          run={() => showPlaces('machines')}
        />
      ) : null}
      {machine ? (
        <PlaceRow
          label={`Manage ${machine.name}`}
          detail={rowLine(machine)}
          trailing="chevron"
          run={() => onManage(machine)}
        />
      ) : null}
    </PlacesGroup>
  )
}

/** The page of the machine in use: Back returns to the drawer; Computer section switches or
 *  manages computers; Projects section lists the current computer's projects. */
function Page(props: CrumbsProps & { readonly view: ViewState | null }) {
  const { work, view } = props
  const rows = useMachineRows(props, view)
  const details = useMachineDetails(props)
  const [query, setQuery] = useState('')
  const machine =
    rows.find((row) => IN_USE[row.status]) ?? rows.find((row) => row.id === props.server)
  const projects = view?.projects ?? []
  const openFolder = work?.openFolder
  return (
    <div className="lx-places-page" onKeyDown={escapeBack}>
      <PlacesHead
        back={{ label: 'Back', run: leave }}
        title={machine?.name ?? 'No computer'}
        under={machine ? rowLine(machine) : 'Add one to open its projects'}
        open={machine ? () => details(machine, true) : undefined}
        add={openFolder ? { label: 'Open Folder', run: openFolder } : undefined}
      />
      <div className="lx-places-body">
        <ComputerSection
          rows={rows}
          machine={machine}
          canList={rows.length > 0 || Boolean(props.addServer)}
          onManage={(row) => details(row, true)}
        />
        {work === null ? null : (
          <PlacesGroup name="Projects">
            {projects.length >= FIELD_FROM ? (
              <PlacesFind label="Find a project" query={query} set={setQuery} />
            ) : null}
            <Projects work={work} projects={projects} query={query} />
          </PlacesGroup>
        )}
      </div>
    </div>
  )
}

function WithView(props: CrumbsProps & { readonly work: CrumbWork }) {
  const { view } = usePageSnapshot(props.work.store)
  return <Page {...props} view={view} />
}

function ProjectsOver(props: CrumbsProps) {
  return props.work === null ? (
    <Page {...props} view={null} />
  ) : (
    <WithView {...props} work={props.work} />
  )
}

/** The page of places shown over the drawer's pages. */
const PAGES: { readonly [P in PlacesAt]: (props: CrumbsProps) => ReactNode } = {
  projects: ProjectsOver,
  machines: MachinesOver,
}

export function PlacesPage(props: CrumbsProps) {
  const Shown = PAGES[usePlacesAt() ?? 'projects']
  return <Shown {...props} />
}
