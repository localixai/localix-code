/**
 * What the menu of an entry of the Files tree offers, in groups: a folder makes a file or a folder
 * in it, opens as a project or a terminal there; a file opens, here or in its default app, and a
 * picture written as text (an svg) as its text too; either is shown in the Finder, named anew or
 * moved to the trash, its path typed into the terminal in sight, and copied, whole or from the
 * project. The project's own folder ('') is the project: neither renamed nor thrown away, nor
 * opened as a project again, and it has no path under itself. What only some hosts do (this Mac's
 * app) is offered only where the host gives it (`HOST_ACTS`).
 */
import { hasTextWay } from './media.ts'

export type EntryAct =
  | 'new-file'
  | 'new-folder'
  | 'open'
  | 'open-text'
  | 'download'
  | 'open-outside'
  | 'open-project'
  | 'new-terminal'
  | 'reveal'
  | 'rename'
  | 'trash'
  | 'give'
  | 'copy-path'
  | 'copy-relative'

/** The acts a host gives or not; the rest every tree that may change its files has. */
export type HostAct = Extract<
  EntryAct,
  'download' | 'open-outside' | 'open-project' | 'new-terminal' | 'reveal' | 'give'
>

export const MENU_WORDS: Readonly<Record<EntryAct, string>> = {
  'new-file': 'New File…',
  'new-folder': 'New Folder…',
  open: 'Open',
  'open-text': 'Open as Text',
  download: 'Download',
  'open-outside': 'Open in Default App',
  'open-project': 'Open as Project',
  'new-terminal': 'New Terminal Here',
  reveal: 'Show in Finder',
  rename: 'Rename…',
  trash: 'Move to Trash',
  give: 'Insert Path in Terminal',
  'copy-path': 'Copy Path',
  'copy-relative': 'Copy Relative Path',
}

type Group = readonly EntryAct[]

/** The menu's groups for the entry at `path` in the project, a folder or a file, with what the
 *  host gives; a group left with nothing is left out. */
export function entryMenu(
  path: string,
  folder: boolean,
  host: ReadonlySet<HostAct> = new Set(),
): readonly Group[] {
  const root = path === ''
  const has = (act: HostAct): readonly EntryAct[] => (host.has(act) ? [act] : [])
  // A picture written as text opens drawn, and its text is a second way (`guard::drawn`).
  const text: Group = hasTextWay(path) ? ['open-text'] : []
  const ways: Group = folder
    ? ['new-file', 'new-folder']
    : ['open', ...text, ...has('download'), ...has('open-outside')]
  const opens: Group = folder ? [...(root ? [] : has('open-project')), ...has('new-terminal')] : []
  const place: Group = [...has('reveal'), ...(root ? [] : (['rename', 'trash'] as const))]
  const copy: Group = root ? ['copy-path'] : ['copy-path', 'copy-relative']
  return [ways, opens, place, has('give'), copy].filter((group) => group.length > 0)
}
