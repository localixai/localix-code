/**
 * The phone drawer's one top line carries the shown page's own acts, as a phone's settings line
 * names its page: a page gives its acts there instead of a band of its own over its list (Files'
 * New File and New Folder). The drawer says where the acts go and which page is shown
 * (`phone-drawer.tsx`); a page asks with its id and puts its acts there only while it is the one
 * shown.
 */
import { createContext, useContext } from 'react'

export interface DrawerActsAt {
  /** Where the acts are drawn: the line's end. */
  readonly node: HTMLElement | null
  /** The page shown, by its id. */
  readonly page: string
}

export const DrawerActs = createContext<DrawerActsAt | null>(null)

/**
 * Outside the drawer, `undefined`: the page draws its own band. In it, where the page's acts go,
 * or `null` while another page is shown (or the line is not drawn yet).
 */
export function useDrawerActs(page: string): HTMLElement | null | undefined {
  const at = useContext(DrawerActs)
  if (at === null) return undefined
  return at.page === page ? at.node : null
}
