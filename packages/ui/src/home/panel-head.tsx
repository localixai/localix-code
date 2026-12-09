/**
 * A page inside a panel (its detail, with Back) takes the panel's own head, its title and Back,
 * where the ui frames the panel (`history.tsx`); in a host's frame without a head (the phone's
 * sheet) there is none, and the page draws its own.
 */
import { createContext, useContext } from 'react'

/** A page inside a panel (its detail, with Back): it takes the panel's head while it is shown. */
export interface PanelHead {
  readonly title: string
  readonly back: () => void
}

export const PanelHeadContext = createContext<((head: PanelHead | null) => void) | null>(null)

export function usePanelHead(): ((head: PanelHead | null) => void) | null {
  return useContext(PanelHeadContext)
}
