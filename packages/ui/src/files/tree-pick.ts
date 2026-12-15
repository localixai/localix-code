/**
 * The entries chosen in the Files tree, as a desktop tree chooses them: a press chooses one, ⌘ (or
 * Ctrl) adds or takes away one, ⇧ chooses the run of rows from the last one pressed. A drag of a
 * chosen row takes every chosen entry with it (a folder's own entries left out, as they go with
 * it); a drag of another row takes that row alone. Pure.
 */

export interface TreePick {
  readonly chosen: ReadonlySet<string>
  /** The row a ⇧ press runs from. */
  readonly anchor: string | null
}

export const NO_PICK: TreePick = { chosen: new Set(), anchor: null }

/** How a press was made. */
export interface PressKeys {
  readonly meta: boolean
  readonly shift: boolean
}

/** The choice after a press on `path`, `order` being the rows as drawn. */
export function pressed(
  now: TreePick,
  path: string,
  keys: PressKeys,
  order: readonly string[],
): TreePick {
  if (keys.shift && now.anchor !== null) {
    const from = order.indexOf(now.anchor)
    const to = order.indexOf(path)
    if (from >= 0 && to >= 0) {
      const run = order.slice(Math.min(from, to), Math.max(from, to) + 1)
      return { chosen: new Set(run), anchor: now.anchor }
    }
  }
  if (keys.meta) {
    const chosen = new Set(now.chosen)
    if (chosen.has(path)) chosen.delete(path)
    else chosen.add(path)
    return { chosen, anchor: path }
  }
  return { chosen: new Set([path]), anchor: path }
}

/** Whether a press only changes the choice (⌘ or ⇧): it then opens nothing. */
export const choosingOnly = (keys: PressKeys): boolean => keys.meta || keys.shift

/** The paths a drag of `path` takes: every chosen one when it is chosen among others, else it
 * alone; an entry inside a chosen folder is left out, as it goes with the folder. */
export function draggedPaths(now: TreePick, path: string): string[] {
  if (!now.chosen.has(path) || now.chosen.size < 2) return [path]
  const all = [...now.chosen]
  return all.filter((one) => !all.some((other) => other !== one && one.startsWith(`${other}/`)))
}
