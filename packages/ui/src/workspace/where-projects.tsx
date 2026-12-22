/**
 * A computer's projects in the sheet of where the person works (`where-place.tsx`): the open one
 * first and marked, each its name over its folder; a press opens one and shuts the sheet (and the
 * phone's drawer). A long press on a row opens Pin and Remove (`HoldRow`): Remove takes it
 * off the list and leaves its folder where it is. The field over the sheet narrows them.
 */
import type { ProjectRow } from '@localix-code/contracts'

import { HoldRow } from '../controls/hold-row.tsx'
import { homePath, isTemporary } from '../lib/paths.ts'
import { showToast } from '../toast/store.ts'
import type { CrumbWork } from './crumbs-props.ts'
import { useLeaveWhere } from './machine-hooks.ts'
import type { PlaceProject } from './place-entries.tsx'
import { projectRows } from './place-entries.tsx'
import { PlaceRow, PlacesGroup, PlacesMore, placesFound } from './places-parts.tsx'
import { closeWhere } from './where.ts'

/** The open one first, then the computer's own order: the pinned, then the last opened; an
 *  unpinned one in a folder the system clears comes after every other. */
export function whereOrder(
  folder: string,
  projects: readonly ProjectRow[],
): readonly PlaceProject[] {
  const rows = projectRows(folder, projects)
  const pinned = new Set(projects.filter((each) => each.pinned).map((each) => each.path))
  const last = (row: PlaceProject) => isTemporary(row.path) && !pinned.has(row.path)
  const rest = rows.filter((row) => row.path !== folder)
  return [
    ...rows.filter((row) => row.path === folder),
    ...rest.filter((row) => !last(row)),
    ...rest.filter(last),
  ]
}

/** A project's row, with Pin (or Unpin) and, for one not open, Remove from the list. */
function ProjectRowOf(props: {
  readonly work: CrumbWork
  readonly row: PlaceProject
  readonly kept: ProjectRow | undefined
}) {
  const { work, row, kept } = props
  const leave = useLeaveWhere()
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
    <HoldRow label={row.name} acts={acts}>
      <PlaceRow
        label={row.name}
        detail={homePath(row.path)}
        current={open}
        run={() => (open ? closeWhere() : leave(() => work.openProject(row.path)))}
      />
    </HoldRow>
  )
}

/** The computer's projects that hold every word of `query`. */
export function WhereProjects(props: {
  readonly work: CrumbWork
  readonly projects: readonly ProjectRow[]
  readonly query: string
}) {
  const { work, projects, query } = props
  const all = whereOrder(work.folder, projects)
  const found = placesFound(all, query, (row) => `${row.name} ${row.path}`)
  return (
    <PlacesGroup name="Projects">
      {found.total === 0 ? (
        <p className="lx-places-none">{query ? 'No project matches.' : 'No projects yet.'}</p>
      ) : null}
      {found.rows.map((row) => (
        <ProjectRowOf
          key={row.path}
          work={work}
          row={row}
          kept={projects.find((each) => each.path === row.path)}
        />
      ))}
      <PlacesMore shown={found.rows.length} total={found.total} />
    </PlacesGroup>
  )
}
