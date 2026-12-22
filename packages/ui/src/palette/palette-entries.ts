/**
 * What the palette finds, from what the workspace knows: the project's chats, its files (asked of
 * localixd as the person types), the commands, the other projects. Each entry carries what it does
 * when picked. The rules of matching and of the list are the one search's (`@localix-code/view/
 * search`), shared by every client's finder.
 */
import type { Found, Section } from '@localix-code/view/search'
import { counted, laidOut, rank } from '@localix-code/view/search'

import type { IconName } from '../lib/icon-names.ts'

export const PALETTE_SCOPES = ['Sessions', 'Files', 'Commands', 'Projects'] as const
export type PaletteScope = (typeof PALETTE_SCOPES)[number]

export interface PaletteCommand {
  readonly id: string
  readonly title: string
  readonly icon: IconName
  /** Its keys, as the person presses them. */
  readonly keys?: string
  readonly run: () => void
}

interface PaletteAgent {
  readonly name: string
  readonly svg: string | null
}

export interface PaletteSources {
  /** The project open, on localixd's machine. */
  readonly folder: string
  /** The project's chats. */
  readonly sessions: readonly {
    readonly id: string
    readonly title: string
    readonly updatedAt: number
    /** The agent it is with, and its mark; null before one has it. */
    readonly agent: PaletteAgent | null
  }[]
  readonly projects: readonly { readonly path: string; readonly name: string }[]
  readonly commands: readonly PaletteCommand[]
  readonly openSession: (id: string) => void
  /** Null where the host cannot switch projects. */
  readonly openProject: ((path: string) => void) | null
  readonly openFile: (path: string) => void
}

/** How an entry is drawn: a glyph, a file's picture by its path, or a chat's agent. */
type PaletteLook =
  | { readonly icon: IconName }
  | { readonly file: string }
  | { readonly agent: PaletteAgent | null }

export interface PaletteEntry {
  readonly id: string
  readonly scope: PaletteScope
  readonly title: string
  readonly detail: string
  readonly look: PaletteLook
  readonly keys?: string
  readonly run: () => void
}

/** The chats people go back to most, shown before anything is typed. */
const IDLE_SESSIONS = 5

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** The entries known without asking: chats newest first, the commands, the other projects. */
export function syncEntries(sources: PaletteSources): PaletteEntry[] {
  const sessions = sources.sessions
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map((row) => ({
      id: `s ${row.id}`,
      scope: 'Sessions' as const,
      title: row.title.trim() || 'Untitled session',
      detail: '',
      look: { agent: row.agent },
      run: () => sources.openSession(row.id),
    }))
  const commands = sources.commands.map((command) => ({
    id: `c ${command.id}`,
    scope: 'Commands' as const,
    title: command.title,
    detail: '',
    look: { icon: command.icon },
    ...(command.keys === undefined ? {} : { keys: command.keys }),
    run: command.run,
  }))
  const { openProject } = sources
  const projects =
    openProject === null
      ? []
      : sources.projects
          .filter((project) => project.path !== sources.folder)
          .map((project) => ({
            id: `p ${project.path}`,
            scope: 'Projects' as const,
            title: project.name,
            detail: project.path,
            look: { icon: 'folder' as const },
            run: () => openProject(project.path),
          }))
  return [...sessions, ...commands, ...projects]
}

/** The files localixd found, by their name with their folder beside it; folders are left out. */
export function fileEntries(
  sources: PaletteSources,
  found: readonly { readonly path: string; readonly folder: boolean }[],
): PaletteEntry[] {
  return found
    .filter((match) => !match.folder)
    .map((match) => ({
      id: `f ${match.path}`,
      scope: 'Files' as const,
      title: nameOf(match.path),
      detail: folderOf(match.path),
      look: { file: match.path },
      run: () => sources.openFile(match.path),
    }))
}

const ofScope = (entries: readonly PaletteEntry[], scope: PaletteScope) =>
  entries.filter((entry) => entry.scope === scope)

/** Before anything is typed: the newest chats, then the commands to start with. */
function idle(all: readonly PaletteEntry[], scope: PaletteScope | 'All'): Section<PaletteEntry>[] {
  if (scope !== 'All') return [{ title: scope, entries: ofScope(all, scope) }]
  return [
    { title: 'Sessions', entries: ofScope(all, 'Sessions').slice(0, IDLE_SESSIONS) },
    { title: 'Start', entries: ofScope(all, 'Commands') },
  ]
}

/** What answers `query` among the known entries and the files, best first; the files stand
 * after the chats, so a tie keeps a chat first. */
function paletteFound(
  all: readonly PaletteEntry[],
  files: readonly PaletteEntry[],
  query: string,
): Found<PaletteEntry>[] {
  const sessions = ofScope(all, 'Sessions')
  const rest = all.filter((entry) => entry.scope !== 'Sessions')
  return rank([...sessions, ...files, ...rest], query)
}

/** The sections to draw, none of them empty. */
export function paletteSections(
  all: readonly PaletteEntry[],
  files: readonly PaletteEntry[],
  query: string,
  scope: PaletteScope | 'All',
): Section<PaletteEntry>[] {
  const laid =
    query.trim() === ''
      ? idle(all, scope)
      : laidOut(paletteFound(all, files, query), scope, PALETTE_SCOPES)
  return laid.filter((section) => section.entries.length > 0)
}

/** How many entries answer `query` in each scope and in all; null while nothing is typed. */
export function paletteCounts(
  all: readonly PaletteEntry[],
  files: readonly PaletteEntry[],
  query: string,
): Record<PaletteScope | 'All', number> | null {
  if (query.trim() === '') return null
  return counted(paletteFound(all, files, query), PALETTE_SCOPES)
}
