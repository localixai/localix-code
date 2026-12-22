/**
 * The app's menus made from the one shortcut table (`key-table.ts`) with the chords in effect
 * (`shortcuts.ts`): a group for each of the table's groups, in its order, each item its id, its
 * title and its chord (none where the person took it off). A host with a menu bar (the macOS
 * shell) makes its menus from these, again whenever a chord changes, and tells a picked item
 * back (`menuFired`), so a key, a menu item and a button never do different things. Pure.
 */
import type { Bindings } from './shortcuts.ts'
import { isAnywhere, WORKSPACE_KEYS } from './key-table.ts'

export interface MenuItemAsked {
  readonly id: string
  readonly title: string
  readonly keys: string | null
}

export interface MenuGroup {
  readonly title: string
  readonly items: readonly MenuItemAsked[]
}

/** The table's groups as menus, with the chords `bound`. */
export function menuGroups(bound: Bindings): readonly MenuGroup[] {
  const groups = new Map<string, MenuItemAsked[]>()
  // A key of any app is no menu's: in the window New Session is its item.
  for (const key of WORKSPACE_KEYS.filter((each) => !isAnywhere(each))) {
    const items = groups.get(key.group) ?? []
    items.push({ id: key.id, title: key.title, keys: bound[key.id] })
    groups.set(key.group, items)
  }
  return [...groups].map(([title, items]) => ({ title, items }))
}
