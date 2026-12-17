/**
 * The menus of where the person stands, for the head's crumbs (a machine's step, a project's
 * step, `crumbs.tsx`): a machine's menu is the account's machines with Manage, Add and Machines;
 * a project's is Open Folder…, the machine's projects and Close Project. The phone drawer's
 * Projects page (`places-page.tsx`) lists the same projects (`projectRows`).
 */
import type { ProjectRow } from '@localix-code/contracts'

import type { ListEntry } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import type { CrumbsProps } from './crumbs-props.ts'

const MANAGE = '\u0000manage'
const ADD = '\u0000add'
const MANAGE_ONE = '\u0000manage-one'
const CLOSE_PROJECT = '\u0000close'
const OPEN_FOLDER = '\u0000open'

export const baseName = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path

/** The machines' entries, under `group` where the menu holds more than the machines. */
export function machineEntries(
  props: CrumbsProps,
  machines: (() => void) | undefined,
  group = '',
): ListEntry[] {
  return [
    ...props.servers.map((each) => ({
      id: each.id,
      label: each.name,
      detail: each.detail,
      checked: each.id === props.server,
      ...(group === '' ? {} : { group }),
    })),
    ...(props.manageServer
      ? [{ id: MANAGE_ONE, label: 'Manage Computer…', lead: <Icon name="gear" />, group }]
      : []),
    ...(props.addServer
      ? [{ id: ADD, label: 'Add Computer…', lead: <Icon name="plus" />, group }]
      : []),
    ...(machines
      ? [{ id: MANAGE, label: 'Computers…', lead: <Icon name="computer" />, group }]
      : []),
  ]
}

/** What a machine's entry does when picked; false for an id that is not the machines'. */
export function pickMachine(props: CrumbsProps, machines: (() => void) | undefined, id: string) {
  if (id === MANAGE) machines?.()
  else if (id === MANAGE_ONE) props.manageServer?.()
  else if (id === ADD) props.addServer?.()
  else if (props.servers.some((each) => each.id === id)) {
    if (id !== props.server) props.pickServer(id)
  } else return false
  return true
}

/** A project as a row names it: its folder and its name. */
export type PlaceProject = Pick<ProjectRow, 'path' | 'name'>

/** The machine's projects, with the open folder first where it is none of them. */
export function projectRows(
  folder: string,
  projects: readonly ProjectRow[],
): readonly PlaceProject[] {
  const known = folder === '' || projects.some((project) => project.path === folder)
  return known ? projects : [{ path: folder, name: baseName(folder) }, ...projects]
}

export interface ProjectMenu {
  readonly folder: string
  readonly projects: readonly ProjectRow[]
  readonly open: (path: string) => void
  readonly openFolder: (() => void) | undefined
  readonly closeProject: (() => void) | undefined
  /** Add Machine…, here while the machine has no step of its own. */
  readonly addServer: (() => void) | undefined
}

/** The projects' entries: Open Folder… first, then the projects, each its folder, then Close. */
export function projectEntries(menu: ProjectMenu, group = ''): ListEntry[] {
  const { folder, projects, openFolder } = menu
  const none = folder === ''
  const rows = projectRows(folder, projects)
  const grouped = group === '' ? {} : { group }
  return [
    ...(openFolder
      ? [{ id: OPEN_FOLDER, label: 'Open Folder…', lead: <Icon name="folder-plus" />, ...grouped }]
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
      ...grouped,
    })),
    ...(menu.closeProject && !none
      ? [{ id: CLOSE_PROJECT, label: 'Close Project', divided: true, ...grouped }]
      : []),
    ...(menu.addServer
      ? [{ id: ADD, label: 'Add Computer…', lead: <Icon name="plus" />, divided: true }]
      : []),
  ]
}

/** What a project's entry does when picked. */
export function pickProject(menu: ProjectMenu, path: string): void {
  if (path === OPEN_FOLDER) menu.openFolder?.()
  else if (path === CLOSE_PROJECT) menu.closeProject?.()
  else if (path === ADD) menu.addServer?.()
  else if (path !== menu.folder) menu.open(path)
}
