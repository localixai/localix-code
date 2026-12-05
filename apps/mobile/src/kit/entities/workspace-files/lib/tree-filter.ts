/**
 * Filter-as-you-type over the folders read so far, by the one matcher the highlight uses
 * (`match-positions.ts`: exact, prefix, substring, then the query's letters in order), so the
 * letters lit in a row are why it is shown. Folders that only hold matches open; a folder whose
 * own name matches shows all under it.
 */
export interface TreeFilter {
  /** Paths to draw: a match, or a folder above one. */
  readonly visible: ReadonlySet<string>
  /** Folders to open so matches inside show. */
  readonly expand: ReadonlySet<string>
  /** Folders whose own name matched: all read under them is drawn. */
  readonly showAllUnder: ReadonlySet<string>
  /** Entries whose own name matched. */
  readonly matchCount: number
}
