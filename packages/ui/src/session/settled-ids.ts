/**
 * Which of a chat's rows rise in as they come and which simply stand (TERM-160). A row the agent
 * writes now, at the end, rises in; a row that was there when the chat opened, came with its
 * page of history, or was read in above the rest as older history does not: the older page
 * arrives over what the person reads and must not move or fade under their eyes. Pure.
 */

/** Adds to `settled` every id of `items` that does not rise in: all of them while the chat `opening`,
 *  else those above the first id it holds (an older page put on top). */
export function settleIds<Id>(
  settled: Set<Id>,
  items: readonly { readonly id: Id }[],
  opening: boolean,
): void {
  if (opening) {
    for (const item of items) settled.add(item.id)
    return
  }
  const first = items.findIndex((item) => settled.has(item.id))
  for (let index = 0; index < first; index += 1) {
    const item = items[index]
    if (item) settled.add(item.id)
  }
}
