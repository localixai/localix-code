/**
 * Filter-as-you-type over the folders read so far: an entry matches when its name holds what is
 * typed, whatever the case and the accents. Folders that only hold matches open; a folder whose
 * own name matches shows all under it.
 */
import { joinPath } from '../lib/paths.ts'

export interface TreeFilter {
  /** Paths to draw: a match, or a folder above one. */
  readonly visible: ReadonlySet<string>
  /** Folders to open so matches inside show. */
  readonly expand: ReadonlySet<string>
  /** Folders whose own name matched: all read under them is drawn. */
  readonly showAllUnder: ReadonlySet<string>
}

/** A name as the filter compares it: no case, no accents. */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** The folders above `path`, nearest last ('' is the tree's own root and is never listed). */
function above(path: string): string[] {
  const parts = path.split('/')
  return parts.slice(1).map((_, at) => parts.slice(0, at + 1).join('/'))
}

/**
 * The filter for `query` over the folders read so far (`folders`: each folder's entries by its
 * path in the tree, '' for the root): an entry whose name holds the query is drawn with every
 * folder above it, those folders open; a folder whose own name matched shows all read under it.
 * An empty query is no filter.
 */
export function treeFilter(
  folders: Readonly<
    Record<
      string,
      { readonly entries?: readonly { readonly name: string }[] | undefined } | undefined
    >
  >,
  query: string,
): TreeFilter | null {
  const wanted = fold(query.trim())
  if (wanted === '') return null
  const visible = new Set<string>()
  const expand = new Set<string>()
  const showAllUnder = new Set<string>()
  for (const [dir, folder] of Object.entries(folders)) {
    for (const entry of folder?.entries ?? []) {
      if (!fold(entry.name).includes(wanted)) continue
      const path = joinPath(dir, entry.name)
      visible.add(path)
      showAllUnder.add(path)
      for (const folderAbove of above(path)) {
        visible.add(folderAbove)
        expand.add(folderAbove)
      }
    }
  }
  return { visible, expand, showAllUnder }
}
