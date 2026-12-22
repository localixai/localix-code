/**
 * Where a key leads in a tree drawn as one list of rows (the project's files, Git's changes): the
 * arrows, Home and End from the row the keyboard is on. Right goes into an open folder and Left up
 * to the folder a row is in; opening and closing a folder is the tree's own act. Pure.
 */

/** A row as the keys read it: how deep it is, and whether it is open; a file has no `open`. */
interface TreePlace {
  readonly depth: number
  readonly open?: boolean | undefined
}

/** The place `key` leads to from `at` (below 0 for none above it); null when it moves nothing. */
export function treeMove(rows: readonly TreePlace[], at: number, key: string): number | null {
  if (key === 'ArrowDown') return Math.min(rows.length - 1, at + 1)
  if (key === 'ArrowUp') return Math.max(0, at - 1)
  if (key === 'Home') return 0
  if (key === 'End') return rows.length - 1
  const row = rows[at]
  if (!row) return null
  if (key === 'ArrowRight' && row.open === true)
    return (rows[at + 1]?.depth ?? -1) > row.depth ? at + 1 : at
  if (key === 'ArrowLeft' && row.open !== true)
    return rows.findLastIndex((one, i) => i < at && one.depth < row.depth)
  return null
}
