/**
 * What an entry of `files/list` is to a person: localixd names a link as a link and says apart what
 * it leads to (`target`), and a link to a folder is a folder wherever one is chosen, unfolded,
 * attached or opened. The one place this is read, for the folder picker, the Files tree, the `@`
 * list, the links of a chat and the editor's own list.
 */
interface ListedEntry {
  readonly kind: string
  /** For a link: what it leads to; absent for one that leads nowhere. */
  readonly target?: string
}

/** The kinds that lead to another entry, each with the kind it leads to. */
const LEADING: Readonly<Record<string, ((entry: ListedEntry) => string | undefined) | undefined>> =
  { link: ({ target }) => target }

/** The kind of `entry`, a link's being that of what it leads to; one that leads nowhere is `link`. */
export const leadsTo = (entry: ListedEntry): string => LEADING[entry.kind]?.(entry) ?? entry.kind

export const isFolder = (entry: ListedEntry): boolean => leadsTo(entry) === 'dir'
