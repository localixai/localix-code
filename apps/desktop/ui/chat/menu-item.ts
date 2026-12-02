//! An entry of the window's own menu as the chat's menus make it, for the pages' kit to draw
//! (`systemMenu`, `menuUnder`): an item to pick, a submenu, a line between groups, or a head.

/** An entry of a menu. */
export type MenuItem =
  | { readonly label: string; readonly run: () => void; readonly marked?: boolean; readonly off?: boolean }
  | { readonly label: string; readonly items: readonly MenuItem[]; readonly marked?: boolean }
  | { readonly line: true }
  | { readonly head: string }

/** An entry to pick. */
export type Leaf = Extract<MenuItem, { readonly run: () => void }>
