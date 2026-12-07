/**
 * What an entry is to the tree: a folder that opens or a file.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/lib/entry-kinds.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { FileEntry } from '../../../contracts.ts'

interface EntryKind {
  readonly folder: boolean
  readonly opens: boolean
}

/** The kinds of entry this client knows; localixd may send a newer one (protocol 5, open enums). */
type KnownEntryKind = 'dir' | 'file' | 'link' | 'other'

/** What each kind of entry is to the tree (K1): a folder opens under it, a file opens a tab. */
const ENTRY_KINDS: { readonly [K in KnownEntryKind]: EntryKind } = {
  dir: { folder: true, opens: false },
  file: { folder: false, opens: true },
  link: { folder: false, opens: false },
  other: { folder: false, opens: false },
}

const isKnown = (kind: string): kind is KnownEntryKind => Object.hasOwn(ENTRY_KINDS, kind)

/** What an entry is to the tree; a kind this client does not know reads as `other`, never a folder. */
export const entryKind = (kind: FileEntry['kind']): EntryKind =>
  ENTRY_KINDS[isKnown(kind) ? kind : 'other']

/** `name` inside `dir`, both relative to the root (`''` the root itself). */
export const joinPath = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name)
