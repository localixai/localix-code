/**
 * What the menu of an entry of the Files tree offers, in groups, as the desktop's tree does
 * (`apps/desktop/src/browser/host_tree.rs`): a folder makes a file or a folder in it, a file
 * opens; either is named anew or moved to the trash; its path is copied, whole or from the
 * project. The project's own folder ('') is the project: neither renamed nor thrown away, and it
 * has no path under itself.
 */
export type EntryAct =
  | 'new-file'
  | 'new-folder'
  | 'open'
  | 'rename'
  | 'trash'
  | 'copy-path'
  | 'copy-relative'

export const MENU_WORDS: Readonly<Record<EntryAct, string>> = {
  'new-file': 'New File…',
  'new-folder': 'New Folder…',
  open: 'Open',
  rename: 'Rename…',
  trash: 'Move to Trash',
  'copy-path': 'Copy Path',
  'copy-relative': 'Copy Relative Path',
}

/** The menu's groups for the entry at `path` in the project, a folder or a file. */
export function entryMenu(path: string, folder: boolean): readonly (readonly EntryAct[])[] {
  const ways: readonly EntryAct[] = folder ? ['new-file', 'new-folder'] : ['open']
  if (path === '') return [ways, ['copy-path']]
  return [ways, ['rename', 'trash'], ['copy-path', 'copy-relative']]
}
