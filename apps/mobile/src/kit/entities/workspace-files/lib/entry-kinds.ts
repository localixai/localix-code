/**
 * What an entry is to the tree: a folder that opens or a file.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/lib/entry-kinds.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { FileEntry } from '../../../contracts.ts'

/** What each kind of entry is to the tree (K1): a folder opens under it, a file opens a tab. */
export const ENTRY_KINDS: {
  readonly [K in FileEntry['kind']]: { readonly folder: boolean; readonly opens: boolean }
} = {
  dir: { folder: true, opens: false },
  file: { folder: false, opens: true },
  link: { folder: false, opens: false },
  other: { folder: false, opens: false },
}

/** `name` inside `dir`, both relative to the root (`''` the root itself). */
export const joinPath = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name)
